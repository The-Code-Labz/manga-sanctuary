import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import ScrollToTop from "@/components/ScrollToTop";
import Header from "@/components/layout/Header";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import PwaUpdatePrompt from "@/components/pwa/PwaUpdatePrompt";
import HomePage from "./pages/Home";
const MangaDetailPage = lazy(() => import("./pages/MangaDetail"));
const MangaReaderPage = lazy(() => import("./pages/MangaReader"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const LibraryPage = lazy(() => import("./pages/LibraryPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const SubmitMangaPage = lazy(() => import("./pages/SubmitMangaPage"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false },
  },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <PwaUpdatePrompt />
      <InstallPrompt />
      <BrowserRouter>
        <AuthProvider>
          <ScrollToTop />
          <Header />
          <main className="container py-6">
            <Suspense fallback={<div className="py-24 text-center text-sm text-muted-foreground">Loading…</div>}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/manga/:id" element={<MangaDetailPage />} />
              <Route path="/manga/:mangaId/chapter/:chapterId" element={<MangaReaderPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/submit" element={<SubmitMangaPage />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </main>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
