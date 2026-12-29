import { useEffect, useRef, useState } from 'react';
import { RECOGNIZED_ITEMS } from '../../data/appData.js';

/** 촬영한 사진 자리에 보여 줄 가짜 냉장고 내부 장면 */
function FridgeScene({ variant = 0 }) {
  const rows =
    variant === 0
      ? [
          ['🥛', '🥚', '🧈'],
          ['🥬', '🥕', '🍄'],
          ['🥩', '🧊', '🥒'],
        ]
      : [
          ['🥚', '🥛', '🍅'],
          ['🍄', '🥬', '🧅'],
          ['🧊', '🥩', '🥔'],
        ];

  return (
    <div className={`fridge-scene variant-${variant}`} aria-hidden="true">
      {rows.map((row, rowIndex) => (
        <div className="scene-row" key={rowIndex}>
          <div className="scene-items">
            {row.map((emoji, index) => (
              <span key={index}>{emoji}</span>
            ))}
          </div>
          <div className="shelf-line" />
        </div>
      ))}
    </div>
  );
}

export default function CameraScreen({ onBack, onAnalyzed }) {
  const [photos, setPhotos] = useState([]);
  const [flash, setFlash] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const analyzeTimer = useRef(null);
  const flashTimer = useRef(null);

  useEffect(
    () => () => {
      clearTimeout(analyzeTimer.current);
      clearTimeout(flashTimer.current);
    },
    [],
  );

  const capture = () => {
    if (analyzing || photos.length >= 2) return;
    setPhotos((prev) => [...prev, prev.length]);
    setFlash(true);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 180);
  };

  const loadFromGallery = () => {
    if (analyzing) return;
    setPhotos([0, 1]);
  };

  const analyze = () => {
    if (photos.length === 0 || analyzing) return;
    setAnalyzing(true);
    analyzeTimer.current = setTimeout(() => {
      setAnalyzing(false);
      onAnalyzed(RECOGNIZED_ITEMS.map((item) => ({ ...item })));
    }, 1300);
  };

  return (
    <>
      <div className="screen camera-screen">
        <div className="camera-header">
          <button type="button" className="back-btn" onClick={onBack} aria-label="뒤로 가기">
            <span className="back-chevron" aria-hidden="true">
              ‹
            </span>
            <span>냉장고 촬영</span>
          </button>
        </div>

        <div className="camera-body">
          <div className="viewfinder">
            {photos.length > 0 ? (
              <FridgeScene variant={photos[photos.length - 1]} />
            ) : (
              <span className="viewfinder-text">
                냉장고 문을 활짝 열고
                <br />
                칸별로 찍어 주세요
              </span>
            )}
            {flash && <div className="camera-flash" />}
          </div>

          <div className="thumbs-row">
            {[0, 1].map((slot) => (
              <div key={slot} className={`thumb ${photos[slot] != null ? 'filled' : ''}`}>
                {photos[slot] != null ? <FridgeScene variant={slot} /> : null}
              </div>
            ))}
            <button type="button" className="gallery-btn" onClick={loadFromGallery}>
              찍은 사진 {photos.length}장 · 갤러리에서 불러오기
            </button>
          </div>

          <button
            type="button"
            className="shutter"
            onClick={capture}
            aria-label={photos.length >= 2 ? '사진을 모두 찍었어요' : '사진 찍기'}
          >
            <span className="shutter-inner" />
          </button>
          {photos.length >= 2 && <p className="camera-hint">사진 2장을 모두 찍었어요. 아래 버튼으로 분석해 주세요.</p>}
        </div>

        <div className="camera-footer">
          <button type="button" className="btn-primary" disabled={photos.length === 0} onClick={analyze}>
            {photos.length === 0 ? '사진을 먼저 찍어 주세요' : `사진 ${photos.length}장 분석하기`}
          </button>
        </div>
      </div>

      {analyzing && (
        <div className="overlay-center" role="status" aria-live="polite">
          <div className="overlay-card">
            <div className="spinner" aria-hidden="true" />
            <div className="overlay-title">재료를 인식하는 중…</div>
            <div className="overlay-sub">사진 속 재료를 찾아 이름을 붙이고 있어요</div>
          </div>
        </div>
      )}
    </>
  );
}
