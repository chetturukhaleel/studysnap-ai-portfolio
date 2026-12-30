import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

function parseProcStat(text) {
  const close = text.lastIndexOf(")");
  if (close < 0) return null;
  const fields = text.slice(close + 1).trim().split(/\s+/);
  if (fields.length < 13) return null;
  const ppid = Number(fields[1]);
  const cpuTicks = Number(fields[11]) + Number(fields[12]);
  return Number.isInteger(ppid) && Number.isFinite(cpuTicks) ? { ppid, cpuTicks } : null;
}

/** Linux process-tree RSS/CPU snapshot. Returns null on platforms without /proc. */
export function readProcessTreeSnapshot(rootPid = process.pid, procRoot = "/proc") {
  const rows = new Map();
  try {
    for (const entry of fs.readdirSync(procRoot)) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      try {
        const stat = parseProcStat(fs.readFileSync(path.join(procRoot, entry, "stat"), "utf8"));
        if (!stat) continue;
        const status = fs.readFileSync(path.join(procRoot, entry, "status"), "utf8");
        const rssKb = Number(status.match(/^VmRSS:\s+(\d+)\s+kB/m)?.[1] || 0);
        rows.set(pid, { pid, ...stat, rssBytes: rssKb * 1024 });
      } catch {
        // Processes may exit between reading /proc entries; ignore those rows.
      }
    }
  } catch {
    return null;
  }

  if (!rows.has(rootPid)) return null;
  const pids = new Set([rootPid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows.values()) {
      if (pids.has(row.ppid) && !pids.has(row.pid)) {
        pids.add(row.pid);
        changed = true;
      }
    }
  }
  const processes = [...pids].map((pid) => rows.get(pid)).filter(Boolean);
  return {
    rssBytes: processes.reduce((sum, row) => sum + row.rssBytes, 0),
    cpuTicks: processes.reduce((sum, row) => sum + row.cpuTicks, 0),
    processCount: processes.length,
    childProcessCount: Math.max(0, processes.length - 1),
    cpuTicksByPid: new Map(processes.map((row) => [row.pid, row.cpuTicks])),
  };
}

export function readContainerMemoryBytes(cgroupRoot = "/sys/fs/cgroup") {
  for (const candidate of [
    path.join(cgroupRoot, "memory.current"),
    path.join(cgroupRoot, "memory", "memory.usage_in_bytes"),
  ]) {
    try {
      const bytes = Number(fs.readFileSync(candidate, "utf8").trim());
      if (Number.isFinite(bytes) && bytes >= 0) return bytes;
    } catch {
      // cgroup v1/v2 paths vary across runtimes; check both common layouts.
    }
  }
  return null;
}

/**
 * Emit bounded processing telemetry with no prompts, media paths, or provider
 * responses. Linux samples /proc descendants and cgroup memory; other systems
 * fall back to Node-process RSS and CPU.
 */
export async function measureStage(jobId, stage, operation, {
  provider,
  logger = console,
  sampleIntervalMs = 1_000,
  onStage,
} = {}) {
  const startedAt = performance.now();
  let peakProcessRssBytes = process.memoryUsage.rss();
  let peakProcessTreeRssBytes = peakProcessRssBytes;
  let peakContainerMemoryBytes = readContainerMemoryBytes() ?? peakProcessRssBytes;
  let peakChildProcessCount = 0;
  let sampledProcessTreeCpuMs = 0;
  const accumulatedCpuTicks = new Map();
  const sampleTree = () => {
    const snapshot = readProcessTreeSnapshot();
    if (!snapshot) return;
    peakProcessTreeRssBytes = Math.max(peakProcessTreeRssBytes, snapshot.rssBytes);
    peakChildProcessCount = Math.max(peakChildProcessCount, snapshot.childProcessCount);
    const containerBytes = readContainerMemoryBytes();
    if (containerBytes !== null) peakContainerMemoryBytes = Math.max(peakContainerMemoryBytes, containerBytes);
    for (const [pid, ticks] of snapshot.cpuTicksByPid) {
      const previous = accumulatedCpuTicks.get(pid);
      if (previous !== undefined) sampledProcessTreeCpuMs += Math.max(0, ticks - previous) * 10;
      accumulatedCpuTicks.set(pid, ticks);
    }
  };
  const linuxTreeAccounting = Boolean(readProcessTreeSnapshot());
  const nodeCpuStart = process.cpuUsage();
  sampleTree();
  const sampler = setInterval(() => {
    peakProcessRssBytes = Math.max(peakProcessRssBytes, process.memoryUsage.rss());
    sampleTree();
  }, sampleIntervalMs);
  sampler.unref?.();

  const emit = (status, error) => {
    const nodeCpu = process.cpuUsage(nodeCpuStart);
    const nodeCpuMs = (nodeCpu.user + nodeCpu.system) / 1_000;
    const metric = {
    jobId,
    stage,
    status,
    durationMs: Math.round(performance.now() - startedAt),
    processPeakRssBytes: peakProcessRssBytes,
    processTreePeakRssBytes: peakProcessTreeRssBytes,
    containerPeakMemoryBytes: peakContainerMemoryBytes,
    peakChildProcessCount,
    processTreeCpuMs: linuxTreeAccounting
      ? Math.round(sampledProcessTreeCpuMs)
      : Math.round(nodeCpuMs),
    processTreeMetricsSource: linuxTreeAccounting ? "linux_proc_sampled" : "node_only",
    ...(provider ? { provider } : {}),
    ...(error ? { errorName: error.name || "Error", errorCode: typeof error.code === "string" ? error.code.slice(0, 40) : undefined } : {}),
    };
    logger.info("[processing-stage]", JSON.stringify(metric));
    return metric;
  };

  try {
    const result = await operation();
    peakProcessRssBytes = Math.max(peakProcessRssBytes, process.memoryUsage.rss());
    sampleTree();
    const metric = emit("succeeded");
    try { await onStage?.(metric); } catch { /* Telemetry persistence must not change stage results. */ }
    return result;
  } catch (error) {
    peakProcessRssBytes = Math.max(peakProcessRssBytes, process.memoryUsage.rss());
    sampleTree();
    const metric = emit("failed", error);
    try { await onStage?.(metric); } catch { /* Preserve the stage's original failure. */ }
    throw error;
  } finally {
    clearInterval(sampler);
  }
}
