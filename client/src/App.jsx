import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";

const HomePage = lazy(() => import("./pages/HomePage"));
const StatusPage = lazy(() => import("./pages/StatusPage"));
const FlashcardsPage = lazy(() => import("./pages/FlashcardsPage"));
const ReelsPage = lazy(() => import("./pages/ReelsPage"));
const ReelsLandingPage = lazy(() => import("./pages/ReelsLandingPage"));
const UpscalePage = lazy(() => import("./pages/UpscalePage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<main className="min-h-screen bg-depth text-white grid place-items-center" role="status" aria-live="polite">Loading StudySnap…</main>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/status/:jobId" element={<StatusPage />} />
          <Route path="/flashcards/:jobId" element={<FlashcardsPage />} />
          <Route path="/reels/:jobId" element={<ReelsPage />} />
          <Route path="/reels-creator" element={<ReelsLandingPage />} />
          <Route path="/upscale" element={<UpscalePage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
