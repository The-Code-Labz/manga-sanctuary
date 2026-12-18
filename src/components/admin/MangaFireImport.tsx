import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";

interface ImportJob {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  progress: number;
  total: number | null;
  imported: number | null;
  error: string | null;
}

const num = (v: string) => (v.trim() === "" ? null : Number(v));

export default function MangaFireImport({ mangaId }: { mangaId: string }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState("");
  const [lang, setLang] = useState("en");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const job = useQuery({
    queryKey: ["import-job", mangaId],
    queryFn: async (): Promise<ImportJob | null> => {
      const { data, error } = await (supabase as any)
        .from("import_jobs")
        .select("id, status, progress, total, imported, error")
        .eq("manga_id", mangaId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as ImportJob | null) ?? null;
    },
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "queued" || s === "running" ? 3000 : false;
    },
  });

  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("manga-sanctuary-manga-import-mangafire", {
        body: { manga_id: mangaId, source_url: url.trim(), lang, chapter_from: num(from), chapter_to: num(to) },
      });
      if (error) throw error;
      if (data?.success === false) throw new Error(data?.reason || "Could not queue import");
      return data;
    },
    onSuccess: (d) => {
      toast.success(d?.reused ? "An import is already running" : "Import queued");
      qc.invalidateQueries({ queryKey: ["import-job", mangaId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const j = job.data;
  const active = j?.status === "queued" || j?.status === "running";
  const pct = Math.round((j?.progress ?? 0) * (j && j.progress <= 1 ? 100 : 1));

  return (
    <div className="space-y-2 rounded-lg border border-border/30 bg-card p-3">
      <div className="flex items-center gap-2 text-sm font-semibold"><Download className="h-4 w-4 text-primary" />Import from MangaFire</div>
      <div className="flex flex-col sm:flex-row gap-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mangafire.to/title/..." className="flex-1" />
        <Input value={lang} onChange={(e) => setLang(e.target.value)} placeholder="lang" className="w-16" />
        <Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="from" type="number" className="w-20" />
        <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="to" type="number" className="w-20" />
        <Button onClick={() => start.mutate()} disabled={!url.trim() || start.isPending || active}>
          {start.isPending || active ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import"}
        </Button>
      </div>
      {j && (
        <p className="text-xs text-muted-foreground">
          {j.status}{active || j.status === "done" ? ` · ${j.imported ?? 0}/${j.total ?? "?"} chapters · ${pct}%` : ""}
          {j.error ? ` · ${j.error}` : ""}
        </p>
      )}
      <p className="text-xs text-muted-foreground">Imports originals only. Translation stays a manual button on JP/CN/KR titles.</p>
    </div>
  );
}
