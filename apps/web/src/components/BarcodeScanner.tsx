import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => {
      detect: (input: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
    };
  }
}

export function BarcodeScanner({ onDetected }: { onDetected: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = () => {
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
  };

  useEffect(() => stop, []);

  const start = async () => {
    if (!window.BarcodeDetector) {
      setError("Камера-сканер не поддерживается браузером. Используйте ручной ввод.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {
            ideal: "environment"
          }
        }
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const detector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "code_128", "qr_code"]
      });

      setError(null);
      setActive(true);

      let lastCheck = 0;
      const tick = async (timestamp: number) => {
        if (!videoRef.current) {
          return;
        }

        if (timestamp - lastCheck >= 400) {
          lastCheck = timestamp;
          const codes = await detector.detect(videoRef.current);
          const code = codes.find((item) => item.rawValue)?.rawValue;
          if (code) {
            onDetected(code);
            stop();
            return;
          }
        }

        frameRef.current = requestAnimationFrame(tick);
      };

      frameRef.current = requestAnimationFrame(tick);
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : "Не удалось открыть камеру");
      stop();
    }
  };

  return (
    <div className="scanner-box">
      <div className="scanner-head">
        <div>
          <strong>Сканирование камерой</strong>
          <p className="muted">Наведите камеру на штрихкод. Если камера занята, можно ввести код вручную.</p>
        </div>
        {!active ? (
          <button type="button" className="ghost-button" onClick={() => void start()}>
            Открыть камеру
          </button>
        ) : (
          <button type="button" className="ghost-button" onClick={stop}>
            Закрыть
          </button>
        )}
      </div>

      <div className="scanner-stage">
        <video ref={videoRef} className={active ? "scanner-video active" : "scanner-video"} muted playsInline />
        {!active ? (
          <div className="scanner-placeholder">
            <div className="scanner-target" />
            <span>Камера выключена</span>
          </div>
        ) : (
          <div className="scanner-overlay">
            <div className="scanner-target" />
          </div>
        )}
      </div>

      {error ? <span className="warning-text">{error}</span> : null}
    </div>
  );
}
