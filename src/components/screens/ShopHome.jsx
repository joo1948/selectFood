import { useEffect, useRef, useState } from 'react';
import { SHOPPING_MALLS } from '../../data/appData.js';

export default function ShopHome({ mall, onMallChange, onStartAnalysis }) {
  const [busy, setBusy] = useState(null); // 'capture' | 'share' | null
  const timerRef = useRef(null);

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
    },
    [],
  );

  const trigger = (mode) => {
    if (busy) return;
    setBusy(mode);
    timerRef.current = setTimeout(() => {
      setBusy(null);
      onStartAnalysis(mode);
    }, 1200);
  };

  return (
    <>
      <div className="screen">
        <div className="screen-body">
          <h1 className="page-title">장보기</h1>

          <h2 className="shop-headline">
            사려는 재료로 뭘 만들 수 있을지
            <br />
            미리 알려드려요
          </h2>

          <button type="button" className="shop-card" onClick={() => trigger('capture')}>
            <span className="shop-card-title">장바구니·주문내역 캡처 올리기</span>
            <span className="shop-card-desc">
              쇼핑 앱 화면을 캡처해서 올리면 상품명을 읽어 재료로 바꿔요.
            </span>
          </button>

          <button type="button" className="shop-card" onClick={() => trigger('share')}>
            <span className="shop-card-title">쇼핑 앱에서 상품 공유하기</span>
            <span className="shop-card-desc">
              상품 화면에서 공유 → 음식추천기를 고르면 바로 확인돼요.
            </span>
          </button>

          <div className="section-label">이런 쇼핑몰에서 쓸 수 있어요</div>
          <div className="mall-chips">
            {SHOPPING_MALLS.map((name) => {
              const active = mall === name;
              return (
                <button
                  key={name}
                  type="button"
                  className={`chip outline ${active ? 'active-soft' : ''}`}
                  aria-pressed={active}
                  onClick={() => onMallChange(active ? null : name)}
                >
                  {name}
                </button>
              );
            })}
          </div>

          <div className="notice-green">
            쇼핑몰 주문내역 자동 연동은 쇼핑 분야 마이데이터가 시행되면 지원할 예정이에요.
          </div>
        </div>

        <div className="screen-footer">
          <button type="button" className="btn-primary" onClick={() => trigger('capture')}>
            캡처 올리기
          </button>
        </div>
      </div>

      {busy && (
        <div className="overlay-center" role="status" aria-live="polite">
          <div className="overlay-card">
            <div className="spinner" aria-hidden="true" />
            <div className="overlay-title">
              {busy === 'share' ? '공유한 상품을 분석하고 있어요' : '장바구니 캡처를 분석하고 있어요'}
            </div>
            <div className="overlay-sub">상품명을 읽어 재료 이름으로 바꾸는 중…</div>
          </div>
        </div>
      )}
    </>
  );
}
