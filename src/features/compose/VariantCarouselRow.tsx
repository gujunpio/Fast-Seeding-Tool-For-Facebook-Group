import { useRef, useState } from "react";
import { sanitizeEditorHtml } from "../../core/ai/htmlSanitizer";
import { vi } from "../../i18n/vi";
import type { Variant, VariantPart } from "../../shared/types";
import { RichTextEditor } from "./RichTextEditor";

interface VariantCarouselRowProps {
  part: VariantPart;
  variants: Variant[];
  selectedVariantId: string | null;
  busy: boolean;
  onSelectForCombine: (variantId: string) => void;
  onToggleApproved: (variant: Variant) => void;
  onSaveEdit: (variant: Variant, newHtml: string) => Promise<void>;
  onRegenerateOne: (variant: Variant) => Promise<void>;
  onGeneratePart: (part: VariantPart) => Promise<void>;
}

export function VariantCarouselRow({
  part,
  variants,
  selectedVariantId,
  busy,
  onSelectForCombine,
  onToggleApproved,
  onSaveEdit,
  onRegenerateOne,
  onGeneratePart,
}: VariantCarouselRowProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const scrollByCard = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const firstCard = track.firstElementChild as HTMLElement | null;
    const step = (firstCard?.offsetWidth ?? 300) + 12;
    track.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  let aiCounter = 0;

  return (
    <section
      className="carousel-section"
      aria-roledescription="carousel"
      aria-label={vi.compose.partTitles[part]}
    >
      <div className="section-toolbar">
        <h3 className="carousel-heading">{vi.compose.partTitles[part]}</h3>
        <div className="button-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void onGeneratePart(part)}
          >
            {vi.compose.generatePartButton}
          </button>
          {variants.length > 1 && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => scrollByCard(-1)}
              >
                {vi.compose.prevSlide}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => scrollByCard(1)}
              >
                {vi.compose.nextSlide}
              </button>
            </>
          )}
        </div>
      </div>

      {variants.length === 0 ? (
        <p className="hint">{vi.compose.carouselsEmpty}</p>
      ) : (
        <div
          ref={trackRef}
          className="carousel-track"
          role="group"
          aria-label={vi.compose.partTitles[part]}
        >
          {variants.map((variant, idx) => {
            if (!variant.isOriginal) aiCounter += 1;
            const isSelected = variant.id === selectedVariantId;
            const isEditing = editingId === variant.id;
            const hasWarnings = variant.warnings.length > 0;

            return (
              <article
                key={variant.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${idx + 1} / ${variants.length}`}
                className={`carousel-card ${isSelected ? "carousel-card-selected" : ""} ${hasWarnings ? "variant-card-warning" : ""}`}
              >
                <div className="variant-card-header">
                  <div className="badge-row">
                    <span
                      className={`pill ${variant.isOriginal ? "pill-neutral" : "pill-active"}`}
                    >
                      {variant.isOriginal
                        ? vi.compose.originalBadge
                        : vi.compose.variantBadge(aiCounter)}
                    </span>
                    {hasWarnings && (
                      <span className="pill pill-warning">
                        {vi.compose.warningBadge(variant.warnings.length)}
                      </span>
                    )}
                  </div>

                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={variant.approved}
                      onChange={() => onToggleApproved(variant)}
                    />
                    <span>{vi.compose.includeInRotation}</span>
                  </label>
                </div>

                {hasWarnings && (
                  <ul className="warning-list">
                    {variant.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}

                {isEditing ? (
                  <div className="stack">
                    <RichTextEditor
                      id={`edit-slide-${variant.id}`}
                      label={vi.compose.editButton}
                      hint=""
                      value={editDraft}
                      onChange={setEditDraft}
                    />
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={async () => {
                          await onSaveEdit(variant, editDraft);
                          setEditingId(null);
                        }}
                      >
                        {vi.compose.saveEditButton}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        {vi.compose.cancelEditButton}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="variant-html-body carousel-card-body"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeEditorHtml(variant.text),
                    }}
                  />
                )}

                {!isEditing && (
                  <div className="carousel-card-footer">
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingId(variant.id);
                          setEditDraft(variant.text);
                        }}
                      >
                        {vi.compose.editButton}
                      </button>
                      {!variant.isOriginal && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => void onRegenerateOne(variant)}
                        >
                          {vi.compose.regenerateButton}
                        </button>
                      )}
                    </div>

                    {isSelected ? (
                      <span
                        className="combine-status-badge combine-status-active"
                        aria-live="polite"
                      >
                        ✓ {vi.compose.selectedForCombine}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="combine-status-badge combine-status-idle"
                        onClick={() => onSelectForCombine(variant.id)}
                      >
                        {vi.compose.pickForCombine}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
