import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Camera, Printer, X } from 'lucide-react';
import type { Product } from '../types';
import { formatINR } from '../utils/timezone';

interface BarcodeDisplayProps {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
}

export const BarcodeSVG: React.FC<BarcodeDisplayProps> = ({
  value,
  height = 48,
  width = 1.6,
  displayValue = true,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        lineColor: '#0F172A',
        width,
        height,
        displayValue,
        fontSize: 12,
        margin: 4,
      });
    } catch {
      // Fallback safely if invalid chars
    }
  }, [value, height, width, displayValue]);

  return <svg ref={svgRef} className="max-w-full" />;
};

interface BarcodeStickerModalProps {
  product: Product | null;
  garageName: string;
  onClose: () => void;
}

export const BarcodeStickerModal: React.FC<BarcodeStickerModalProps> = ({
  product,
  garageName,
  onClose,
}) => {
  const [copies, setCopies] = useState(4);
  if (!product) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Print Barcode Stickers"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between no-print">
          <div>
            <h3 className="text-base font-bold text-slate-900">Code 128 Barcode Sticker Print</h3>
            <p className="text-xs text-slate-500">
              {product.name} · {product.barcode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Barcode Print"
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2">
            <label htmlFor="sticker-copies" className="text-xs font-medium text-slate-700">
              Sticker Copies:
            </label>
            <input
              id="sticker-copies"
              type="number"
              min={1}
              max={40}
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
              className="w-20 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
            />
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" /> Print Stickers
          </button>
        </div>

        <div id="printable-area" className="p-5 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white">
          {Array.from({ length: copies }).map((_, idx) => (
            <div
              key={idx}
              className="border border-dashed border-slate-300 rounded-lg p-2.5 flex flex-col items-center text-center bg-white"
            >
              <div className="text-[10px] font-bold text-slate-700 truncate w-full">{garageName}</div>
              <div className="text-xs font-semibold text-slate-900 truncate w-full mt-0.5">{product.name}</div>
              <div className="my-1">
                <BarcodeSVG value={product.barcode} height={36} width={1.3} />
              </div>
              <div className="text-xs font-mono font-bold text-slate-900">
                MRP / Price: {formatINR(product.sellingPrice)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface CameraScannerModalProps {
  open: boolean;
  onScan: (code: string) => void;
  onClose: () => void;
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({ open, onScan, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<string>('Initializing camera...');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    let rafId = 0;

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('Camera API unavailable on this device/browser. Enter barcode manually below or use a USB/Bluetooth scanner.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        // Check native BarcodeDetector API (supported on Android Chrome)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const DetectorCtor = (window as any).BarcodeDetector;
        if (!DetectorCtor) {
          setStatus('Camera active. Native BarcodeDetector is not enabled in this browser—use manual entry or USB/Bluetooth scanner below.');
          return;
        }

        setStatus('Point camera at Code 128 / EAN barcode...');
        const detector = new DetectorCtor({ formats: ['code_128', 'ean_13', 'ean_8', 'code_39', 'qr_code'] });

        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              onScan(String(barcodes[0].rawValue));
              onClose();
              return;
            }
          } catch {
            // Keep scanning
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setStatus('Camera permission denied or no camera available. Enter barcode manually below.');
      }
    })();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((tr) => tr.stop());
    };
  }, [open, onClose, onScan]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Barcode Camera Scanner"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Camera className="w-4 h-4 text-amber-600" /> Scan Product Barcode
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Barcode Scanner"
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="aspect-video bg-slate-900 rounded-xl overflow-hidden relative flex items-center justify-center">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-amber-500/80 pointer-events-none" />
          </div>

          <p className="text-xs text-slate-600">{status}</p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                onScan(manualCode.trim());
                setManualCode('');
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Or type / USB-scan barcode here..."
              className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-amber-600 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Add Code
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
