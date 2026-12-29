import { getShoppingSummary, withParticle } from '../../lib/helpers.js';

export default function AfterPurchase({ fridge, cart, onBack, onOpenRecipe, onPurchase, onAdjustCart }) {
  const { unlocked, almostOneAway, possibleBefore, possibleAfter, diff } = getShoppingSummary(
    fridge,
    cart,
  );

  const renderCard = (recipe, note, tone) => (
    <div
      key={recipe.id}
      className="recipe-card"
      role="button"
      tabIndex={0}
      onClick={() => onOpenRecipe(recipe.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpenRecipe(recipe.id);
        }
      }}
    >
      <div className="recipe-thumb" aria-hidden="true" />
      <div className="recipe-info">
        <div className="recipe-name">{recipe.name}</div>
        <div className="recipe-meta">
          {recipe.time}분 · {recipe.difficulty} · {recipe.servings}인분
        </div>
        <div className={`recipe-note ${tone}`}>{note}</div>
      </div>
    </div>
  );

  return (
    <div className="screen">
      <div className="screen-body">
        <div className="detail-header">
          <button type="button" className="back-btn" onClick={onBack} aria-label="뒤로 가기">
            <span className="back-chevron" aria-hidden="true">
              ‹
            </span>
            <span>구매 후 추천</span>
          </button>
        </div>

        <div className="gain-banner">
          <div className="gain-num">{diff > 0 ? `+${diff}개` : '0개'}</div>
          <div className="gain-desc">
            장바구니를 사면 만들 수 있는 요리가
            <br />
            {possibleBefore}개에서 {possibleAfter}개로 {diff > 0 ? '늘어요' : '달라지지 않아요'}
          </div>
        </div>

        {unlocked.length > 0 && (
          <>
            <div className="section-label">새로 만들 수 있는 요리</div>
            {unlocked.map(({ recipe, suppliedBy }) =>
              renderCard(recipe, `장바구니의 ${withParticle(suppliedBy, '로')} 완성`, 'possible'),
            )}
          </>
        )}

        {almostOneAway.length > 0 && (
          <>
            <div className="section-label">하나만 더 사면</div>
            {almostOneAway.map(({ recipe, missingName }) =>
              renderCard(recipe, `부족: ${missingName}`, 'almost'),
            )}
          </>
        )}

        {unlocked.length === 0 && almostOneAway.length === 0 && (
          <div className="empty-state">
            <div className="empty-emoji" aria-hidden="true">
              🛒
            </div>
            <div className="empty-title">장바구니로 새로 만들 수 있는 요리가 없어요</div>
            <div className="empty-sub">다른 재료를 더 담거나, 장바구니 분석에서 상품을 재료로 바꿔 보세요.</div>
            <div className="empty-actions">
              <button type="button" className="pill-btn" onClick={onAdjustCart}>
                장바구니 다시 보기
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="screen-footer">
        <button type="button" className="btn-primary" onClick={onPurchase}>
          구매했어요 · 내 냉장고에 추가
        </button>
      </div>
    </div>
  );
}
