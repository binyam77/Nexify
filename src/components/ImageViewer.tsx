import { useEffect } from "react";
import { X } from "lucide-react";
import { useUI } from "../context/UIContext";

interface ImageViewerProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export default function ImageViewer({ src, alt, onClose }: ImageViewerProps) {
  const { setFullscreenModalOpen } = useUI();

  // ሙሉ ማያ modal ሲከፈት BottomNav ይደበቃል፣ ጀርባው አይሸብለልም
  useEffect(() => {
    setFullscreenModalOpen(true);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      setFullscreenModalOpen(false);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, setFullscreenModalOpen]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      className="fixed inset-0 z-[120] bg-black flex items-center justify-center"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] w-9 h-9 rounded-full bg-white/15 hover:bg-white/30 text-white flex items-center justify-center backdrop-blur-md"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="max-w-full max-h-full object-contain select-none"
      />
    </div>
  );
}
