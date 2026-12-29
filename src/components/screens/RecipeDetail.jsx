import { evaluateRecipe, formatQty } from '../../lib/helpers.js';

export default function RecipeDetail({ recipe, fridge, onBack, onCook, onGoShop }) {
  const ev = evaluateRecipe(recipe, fridge);
  const missingNames = ev.missing.map((item) => item.name);

  return (
    <div className="screen">
      <div className="screen-body">
        <div className="detail-header">
          <button type="button" className="back-btn" onClick={onBack} aria-label="뒤로 가기">
            <span className="back-chevron" aria-hidden="true">
              ‹
            </span>
            <span>{recipe.name}</span>
          </button>
        </div>

        <div className="detail-hero" aria-hidden="true" />

        <h1 className="detail-title">{recipe.name}</h1>
        <div className="detail-meta">
          {recipe.time}분 · {recipe.difficulty} · {recipe.servings}인분
        </div>

        <h2 className="detail-section">재료</h2>
        <ul className="ing-list">
          {ev.ingredients.map((ing) => (
            <li key={ing.name} className="ing-row">
              <span className="ing-name">
                {ing.name}
                {ing.amount != null ? ` ${formatQty(ing.amount, ing.unit)}` : ''}
              </span>
              <span className={`ing-status ${ing.owned ? 'own' : 'lack'}`}>
                {ing.owned ? '보유' : '부족'}
              </span>
            </li>
          ))}
        </ul>

        <h2 className="detail-section">조리 순서</h2>
        <ol className="steps">
          {recipe.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      </div>

      <div className="screen-footer">
        {ev.possible ? (
          <button type="button" className="btn-primary" onClick={() => onCook(recipe)}>
            요리 완료 · 쓴 재료 빼기
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={onGoShop}>
            부족한 재료 장보러 가기 ({missingNames.join(', ')})
          </button>
        )}
      </div>
    </div>
  );
}
