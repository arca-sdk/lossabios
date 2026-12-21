import { useId, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation } from "@tanstack/react-query";
import { ConvexError } from "convex/values";
import { Pencil, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { NOTES_MAX_LENGTH } from "../../convex/lib/reservationRules";

export function ChristmasOrderNotes({
  id,
  notes,
  compact = false,
}: {
  id: Id<"christmasOrders">;
  notes?: string;
  compact?: boolean;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState<string>();
  const setNotes = useConvexMutation(api.christmasOrders.setNotes);
  const save = useMutation({
    mutationFn: setNotes,
    onSuccess: () => setDraft(undefined),
  });

  if (draft === undefined) {
    const text = notes && <p className="whitespace-pre-wrap wrap-anywhere">Notas: {notes}</p>;
    if (compact) return text;
    const Icon = notes ? Pencil : Plus;
    return (
      <div className="flex flex-wrap items-baseline gap-2 text-sm">
        {text}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            save.reset();
            setDraft(notes ?? "");
          }}
        >
          <Icon data-icon="inline-start" aria-hidden />
          {notes ? "Editar notas" : "Agregar notas"}
        </Button>
      </div>
    );
  }

  const invalid = save.error instanceof ConvexError && save.error.data?.field === "notes";
  const errorId = `${inputId}-error`;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate({ id, notes: draft });
      }}
    >
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor={inputId}>Notas (visibles para el cliente)</FieldLabel>
        <Textarea
          autoFocus
          id={inputId}
          maxLength={NOTES_MAX_LENGTH}
          value={draft}
          disabled={save.isPending}
          aria-invalid={invalid}
          aria-describedby={save.isError ? errorId : undefined}
          onChange={(event) => {
            if (save.isError) save.reset();
            setDraft(event.target.value);
          }}
        />
        {save.isError && (
          <FieldError id={errorId} role="alert">
            {save.error instanceof ConvexError && save.error.data?.message
              ? save.error.data.message
              : "No se pudieron guardar las notas. Probá de nuevo."}
          </FieldError>
        )}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? "Guardando…" : "Guardar notas"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => setDraft(undefined)}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
