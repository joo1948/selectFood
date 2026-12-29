import { RECIPES } from '../../data/appData.js';
import { evaluateRecipe, formatQty, splitFridge } from '../../lib/helpers.js';

export default function FridgeHome({ fridge, onOpenCamera, onGoRecommend }) {
  const possibleCount = RECIPES.filter((recipe) => evaluateRecipe(recipe, fridge).possible).length;
  const { expiring, stored } = splitFridge(fridge);

  return (
    <div className="screen">
      <div className="screen-body">
        <h1 className="page-title">내 냉장고</h1>

        <button type="button" className="fridge-hero" onClick={onGoRecommend}>
          <span className="fridge-hero-title">지금 만들 수 있는 요리 {possibleCount}개</span>
          <span className="fridge-hero-sub">추천 보러 가기 ›</span>
        </button>

        <div className="fridge-summary">
          재료 {fridge.length}개 · 유통기한 임박 {expiring.length}개
        </div>

        <div className="section-label">유통기한 임박</div>
        {expiring.length === 0 ? (
          <div className="empty-inline">유통기한이 임박한 재료가 없어요.</div>
        ) : (
          expiring.map((item) => (
            <div className="item-row" key={item.id}>
              <span className="item-dot" aria-hidden="true" />
              <span className="item-name">{item.name}</span>
              <span className="item-qty">D-{item.dDay}</span>
            </div>
          ))
        )}

        <div className="section-label">보관 중인 재료</div>
        {stored.length === 0 ? (
          <div className="empty-inline">냉장고가 비었어요. 재료를 촬영해서 채워 보세요.</div>
        ) : (
          stored.map((item) => (
            <div className="item-row" key={item.id}>
              <span className="item-dot" aria-hidden="true" />
              <span className="item-name">{item.name}</span>
              <span className="item-qty">{formatQty(item.amount, item.unit)}</span>
            </div>
          ))
        )}
      </div>

      <div className="screen-footer">
        <button type="button" className="btn-primary" onClick={onOpenCamera}>
          냉장고 촬영하기
        </button>
      </div>
    </div>
  );
}
