import { RECIPES } from '../../data/appData.js';
import { FILTERS, evaluateRecipe, matchesFilters, withParticle } from '../../lib/helpers.js';

export default function RecommendScreen({
  fridge,
  recommendTab,
  onTabChange,
  filters,
  onFiltersChange,
  onOpenRecipe,
  onGoShop,
}) {
  const evaluated = RECIPES.map((recipe) => ({ recipe, ev: evaluateRecipe(recipe, fridge) }));
  const filtered = evaluated.filter(({ recipe }) => matchesFilters(recipe, filters));
  const possible = filtered.filter((entry) => entry.ev.status === 'possible');
  const almost = filtered.filter((entry) => entry.ev.status === 'almost');

  const toggleFilter = (id) => {
    onFiltersChange(
      filters.includes(id) ? filters.filter((filterId) => filterId !== id) : [...filters, id],
    );
  };

  const list = recommendTab === 'possible' ? possible : almost;
  const otherTab = recommendTab === 'possible' ? 'almost' : 'possible';
  const otherCount = otherTab === 'possible' ? possible.length : almost.length;

  const renderCard = ({ recipe, ev }) => {
    const highlight = ev.expiringIngredient
      ? `유통기한 임박한 ${withParticle(ev.expiringIngredient.name, '을')} 써요`
      : '지금 만들 수 있어요';

    return (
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
          {ev.possible ? (
            <div className="recipe-note possible">{highlight}</div>
          ) : (
            <div className="recipe-note almost">
              부족: {ev.missing.map((item) => item.name).join(', ')}
              <button
                type="button"
                className="shop-link"
                onClick={(event) => {
                  event.stopPropagation();
                  onGoShop();
                }}
              >
                · 장보기 ›
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="screen">
      <div className="screen-body">
        <h1 className="page-title">추천 요리</h1>

        <div className="segmented" role="tablist" aria-label="추천 구분">
          <button
            type="button"
            role="tab"
            aria-selected={recommendTab === 'possible'}
            className={`seg-btn ${recommendTab === 'possible' ? 'active' : ''}`}
            onClick={() => onTabChange('possible')}
          >
            바로 가능 {possible.length}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={recommendTab === 'almost'}
            className={`seg-btn ${recommendTab === 'almost' ? 'active' : ''}`}
            onClick={() => onTabChange('almost')}
          >
            거의 가능 {almost.length}
          </button>
        </div>

        <div className="chips" role="group" aria-label="요리 필터">
          {FILTERS.map((filter) => {
            const active = filters.includes(filter.id);
            return (
              <button
                key={filter.id}
                type="button"
                className={`chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleFilter(filter.id)}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        {list.length === 0 ? (
          <div className="empty-state">
            <div className="empty-emoji" aria-hidden="true">
              🍽️
            </div>
            <div className="empty-title">
              {recommendTab === 'possible' ? '바로 만들 수 있는 요리가 없어요' : '거의 가능한 요리가 없어요'}
            </div>
            <div className="empty-sub">
              {filters.length > 0
                ? '필터를 조정하거나 다른 탭을 확인해 보세요.'
                : '냉장고에 재료를 더 채워 보세요.'}
            </div>
            <div className="empty-actions">
              {filters.length > 0 && (
                <button type="button" className="pill-btn" onClick={() => onFiltersChange([])}>
                  필터 초기화
                </button>
              )}
              {otherCount > 0 && (
                <button type="button" className="pill-btn primary" onClick={() => onTabChange(otherTab)}>
                  {otherTab === 'possible'
                    ? `바로 가능 ${otherCount}개 보기`
                    : `거의 가능 ${otherCount}개 보기`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="recipe-list">{list.map(renderCard)}</div>
        )}
      </div>
    </div>
  );
}
