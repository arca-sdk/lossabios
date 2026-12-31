import { useState } from "react";
import { AppWindow, Eye, Link2, PanelTop, Pencil, Plus, Trash2 } from "lucide-react";
import type { Doc } from "../../convex/_generated/dataModel";
import { noticeShowsOn } from "../../convex/lib/notices";
import { closureSummary, type ClosureForNotice } from "@/lib/closure-announcement";
import { formatClosureDays } from "@/lib/booking-closures";
import { IndicatorDot } from "./promos/notice-indicator";
import { NoticePopup } from "./promos/notice-popup";
import { NoticePromo } from "./promos/notice-promo";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

type Notice = Doc<"notices">;

export function AdminNoticeList({
  today, notices, links, busy, edit, remove,
}: {
  today: string;
  notices?: Notice[];
  links?: Map<string, ClosureForNotice[]>;
  busy: boolean;
  edit: (notice?: Notice) => void;
  remove: (notice: Notice) => void;
}) {
  const [preview, setPreview] = useState<Notice>();
  const [deleting, setDeleting] = useState<Notice>();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Avisos en el sitio</h2>
          <p className="text-sm text-muted-foreground">Publicá un mensaje sin cambiar las reservas.</p>
        </div>
        <Button onClick={() => edit()} disabled={busy}>
          <Plus aria-hidden="true" /> Nuevo aviso
        </Button>
      </div>
      {!notices ? (
        <p className="text-sm text-muted-foreground">Cargando avisos…</p>
      ) : notices.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No hay avisos.
        </p>
      ) : notices.map((notice) => {
        const live = noticeShowsOn(notice, today);
        const popup = notice.display === "popup";
        const Format = popup ? AppWindow : PanelTop;
        return (
          <Card key={notice._id}>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className={live ? "bg-emerald-50 text-emerald-800" : ""}>
                  {live ? "Vigente" : "Programado"}
                </Badge>
                <Badge variant="outline">
                  <Format aria-hidden="true" /> {popup ? "Ventana emergente" : "Banner"}
                </Badge>
                {notice.closureChangedAt !== undefined && (
                  <Badge className="bg-amber-100 text-amber-900">Revisar cambios del cierre</Badge>
                )}
                <span className="text-xs text-muted-foreground sm:ml-auto">
                  {formatClosureDays(notice.startDate, notice.endDate)}
                </span>
              </div>
              <p className="font-medium wrap-anywhere">{notice.message}</p>
              {notice.indicator && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <IndicatorDot color={notice.indicator.color} />
                  <span className="wrap-anywhere">{notice.indicator.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatClosureDays(notice.indicator.startDate, notice.indicator.endDate)}
                  </span>
                </div>
              )}
              {links && !links.has(notice._id) && (
                <p className="text-sm text-muted-foreground">
                  Sin cierre vigente o programado vinculado. Este aviso no bloquea reservas.
                </p>
              )}
              {links?.get(notice._id)?.map((closure) => (
                <div key={closure.from} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Link2 aria-hidden="true" className="size-4 shrink-0" />
                  Cierre vinculado · {closureSummary(closure)}
                </div>
              ))}
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button variant="outline" size="sm" onClick={() => setPreview(notice)}>
                  <Eye aria-hidden="true" /> Vista previa
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => edit(notice)}>
                  <Pencil aria-hidden="true" /> Editar
                </Button>
                <Button variant="ghost" size="sm" className="ml-auto text-destructive"
                  disabled={busy} onClick={() => setDeleting(notice)}>
                  <Trash2 aria-hidden="true" /> Quitar
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
      {preview && (preview.display === "popup" ? (
        <NoticePopup messages={[preview.message]} onDismiss={() => setPreview(undefined)} />
      ) : (
        <Dialog open onOpenChange={(open) => { if (!open) setPreview(undefined); }}>
          <DialogContent className="sm:max-w-3xl">
            <DialogTitle>Vista previa del banner</DialogTitle>
            <NoticePromo message={preview.message} shortMessage={preview.shortMessage}
              onDismiss={() => setPreview(undefined)} />
          </DialogContent>
        </Dialog>
      ))}
      {deleting && (
        <Dialog open onOpenChange={(open) => { if (!open) setDeleting(undefined); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Quitar este aviso?</DialogTitle>
              <DialogDescription className="wrap-anywhere">{deleting.message}</DialogDescription>
            </DialogHeader>
            <p>Dejará de aparecer en el sitio. Los cierres de reservas se mantienen.</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleting(undefined)}>Cancelar</Button>
              <Button variant="destructive" disabled={busy} onClick={() => {
                remove(deleting);
                setDeleting(undefined);
              }}>Quitar aviso</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
