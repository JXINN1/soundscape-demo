"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "./ui";

const LeafletPinPicker = dynamic(() => import("./map/LeafletPinPicker"), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center">
      <Spinner label="Loading map…" />
    </div>
  ),
});

export function PinPickerDialog({
  open,
  initial,
  center,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  initial: { lat: number; lng: number } | null;
  center: { lat: number; lng: number; zoom: number } | null;
  onCancel: () => void;
  onConfirm: (p: { lat: number; lng: number }) => void;
}) {
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(initial);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setPicked(initial);
      d.showModal();
    } else if (!open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="pin-title"
      className="m-0 h-dvh max-h-none w-full max-w-none bg-canvas p-0 text-ink backdrop:bg-black/50 sm:m-auto sm:h-[80vh] sm:max-w-xl sm:rounded-3xl"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-[calc(16px+var(--safe-top))]">
            <div>
              <h2 id="pin-title" className="text-lg font-semibold">Choose a place on the map</h2>
              <p className="text-sm text-muted">Tap the map, or press My location to put the pin where you are. You can drag the pin to adjust it. It will be marked as a manually placed pin.</p>
            </div>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <LeafletPinPicker initial={initial} center={center} onChange={setPicked} />
          </div>
          <div className="flex gap-2 px-4 pb-[calc(16px+var(--safe-bottom))] pt-3">
            <Button variant="secondary" className="flex-1" onClick={onCancel}>
              Cancel
            </Button>
            <Button className="flex-1" disabled={!picked} onClick={() => picked && onConfirm(picked)}>
              Use this pin
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
