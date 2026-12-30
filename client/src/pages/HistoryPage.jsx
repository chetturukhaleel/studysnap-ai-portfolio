import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Search, Trash2, ExternalLink, Layers, Sparkles, AlertCircle, Database } from "lucide-react";
import Header from "../components/Header";
import Footer from "../components/Footer";
import { listJobs, deleteJob } from "../api/client";
import { PUBLIC_DEMO, PUBLIC_GUEST } from "../config";

const STATUS_BADGE = {
  done: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  partial: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  processing: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  queued: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  downloading: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  failed: "bg-red-500/15 text-red-300 border-red-500/30",
};

export default function HistoryPage() {
  const [jobs, setJobs] = useState([]);
  const [dbConnected, setDbConnected] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deletingId, setDeletingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listJobs();
      setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      setDbConnected(Boolean(data.dbConnected));
    } catch (err) {
      setError(err.message || "Failed to load job library");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async (jobId) => {
    setDeletingId(jobId);
    try {
      await deleteJob(jobId);
      setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
    } catch (err) {
      setError(err.message || "Failed to delete job");
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = jobs.filter((job) => {
    const matchesStatus = statusFilter === "all" || job.status === statusFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      (job.originalFileName || "").toLowerCase().includes(q) ||
      (job.jobId || "").toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="min-h-screen bg-depth text-white flex flex-col">
      <div className="bg-grain opacity-20" />
      <Header />

      <main className={`relative z-10 container mx-auto px-4 ${(PUBLIC_DEMO || PUBLIC_GUEST) ? "pt-40" : "pt-32"} pb-20 flex-1 max-w-5xl`}>
        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-3">Job Library</h1>
          <p className="text-zinc-400">Re-open processed lectures, study decks, and caption projects.</p>
        </div>

        {(PUBLIC_DEMO || PUBLIC_GUEST) && !loading && (
          <div className="mb-6 p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-100 text-sm">
            {PUBLIC_GUEST
              ? "Only this browser session's guest jobs appear here. Guest data expires automatically and is isolated from owner and other visitor data."
              : "This public library contains only the bundled sample lecture. Jobs, uploads, and personal data are not connected to this demo."}
          </div>
        )}

        {!PUBLIC_DEMO && !PUBLIC_GUEST && !dbConnected && !loading && (
          <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm flex items-start gap-3">
            <Database size={18} className="text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Database not connected</p>
              <p className="text-amber-200/80 text-xs mt-1">
                Configure <code>MONGODB_URI</code> in <code>server/.env</code> to persist uploaded videos. The sample lecture below works offline without a database.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-sm flex items-center gap-2">
            <AlertCircle size={16} className="text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              placeholder="Search by filename or job ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-zinc-900/70 border border-white/10 rounded-lg py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500/60"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-zinc-900/70 border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500/60"
          >
            <option value="all">All statuses</option>
            <option value="done">Done</option>
            <option value="partial">Partial</option>
            <option value="processing">Processing</option>
            <option value="queued">Queued</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {loading ? (
          <div className="glass-tech rounded-xl p-10 text-center text-zinc-400 font-mono text-sm">
            Loading library...
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-tech rounded-xl p-12 text-center space-y-4">
            <p className="text-zinc-400">No matching projects found.</p>
            <Link to={(PUBLIC_DEMO || PUBLIC_GUEST) ? "/status/demo-lecture" : "/"} className="btn-primary-tech inline-flex px-5 py-2.5 text-xs">
              {(PUBLIC_DEMO || PUBLIC_GUEST) ? "Open Sample Lecture" : "Process a Video"}
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((job) => (
              <div
                key={job.jobId}
                className="glass-tech rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-white truncate max-w-md">
                      {job.originalFileName || job.jobId}
                    </h2>
                    {job.processingMode === "browser" && (
                      <span className="px-2 py-0.5 rounded text-[9px] font-mono uppercase bg-sky-400/10 text-sky-200 border border-sky-400/20">
                        Browser-first · source local
                      </span>
                    )}
                    {job.isDemo && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                        Sample
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                        STATUS_BADGE[job.status] || "bg-zinc-800 text-zinc-300 border-white/10"
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-zinc-500 truncate">
                    ID: {job.jobId}
                    {job.createdAt ? ` · ${new Date(job.createdAt).toLocaleDateString()}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/status/${job.jobId}`}
                    className="btn-tech px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <ExternalLink size={13} />
                    <span>Notes</span>
                  </Link>
                  <Link
                    to={`/flashcards/${job.jobId}`}
                    className="btn-tech px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <Layers size={13} />
                    <span>Cards</span>
                  </Link>
                  <Link
                    to={`/reels/${job.jobId}`}
                    className="btn-tech px-3 py-1.5 text-xs inline-flex items-center gap-1.5 text-purple-300"
                  >
                    <Sparkles size={13} />
                    <span>Reels</span>
                  </Link>
                  {!job.isDemo && (
                    <button
                      type="button"
                      disabled={deletingId === job.jobId}
                      onClick={() => handleDelete(job.jobId)}
                      aria-label={`Delete ${job.originalFileName || job.jobId}`}
                      className="btn-tech px-2.5 py-1.5 text-xs text-red-300 hover:border-red-500/40 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
