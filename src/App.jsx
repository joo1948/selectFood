import { useState } from 'react';
import { INITIAL_CART, INITIAL_FRIDGE, RECIPES } from './data/appData.js';
import { cookRecipe, mergeCartIntoFridge, uid, withParticle } from './lib/helpers.js';
import TabBar from './components/TabBar.jsx';
import Toast from './components/Toast.jsx';
import FridgeHome from './components/screens/FridgeHome.jsx';
import CameraScreen from './components/screens/CameraScreen.jsx';
import RecognizeResult from './components/screens/RecognizeResult.jsx';
import RecommendScreen from './components/screens/RecommendScreen.jsx';
import RecipeDetail from './components/screens/RecipeDetail.jsx';
import ShopHome from './components/screens/ShopHome.jsx';
import CartAnalysis from './components/screens/CartAnalysis.jsx';
import AfterPurchase from './components/screens/AfterPurchase.jsx';

export default function App() {
  // 하단 탭: 'fridge' | 'recommend' | 'shop'
  const [tab, setTab] = useState('fridge');
  // 냉장고 탭 내부 화면: 'home' | 'camera' | 'result'
  const [fridgeView, setFridgeView] = useState('home');
  // 카메라 인식 결과 (수정 가능한 목록)
  const [recognized, setRecognized] = useState(null);
  // 내 냉장고 재료
  const [fridge, setFridge] = useState(() => INITIAL_FRIDGE.map((item) => ({ ...item })));
  // 추천 탭 상태
  const [recommendTab, setRecommendTab] = useState('possible');
  const [filters, setFilters] = useState([]);
  // 레시피 상세 (열려 있으면 다른 화면 위에 상세 화면을 보여 줌)
  const [selectedRecipeId, setSelectedRecipeId] = useState(null);
  // 장보기 탭 내부 화면: 'home' | 'analysis' | 'after'
  const [shopView, setShopView] = useState('home');
  const [cart, setCart] = useState(() => INITIAL_CART.map((item) => ({ ...item })));
  const [mall, setMall] = useState(null);
  // 토스트
  const [toast, setToast] = useState(null);

  const showToast = (message) => setToast({ message, key: Date.now() });

  const changeTab = (nextTab) => {
    setSelectedRecipeId(null);
    setTab(nextTab);
    if (nextTab === 'fridge') setFridgeView('home');
    if (nextTab === 'recommend') setFilters([]);
  };

  const goRecommendFromHome = () => {
    setSelectedRecipeId(null);
    setTab('recommend');
    setRecommendTab('possible');
    setFilters([]);
  };

  const goShopFromRecommend = () => {
    setSelectedRecipeId(null);
    setTab('shop');
  };

  // --- 기능 1: 냉장고 촬영 → 인식 결과 확인 → 내 냉장고에 저장 ---
  const openCamera = () => setFridgeView('camera');

  const handleAnalyzed = (items) => {
    setRecognized(items);
    setFridgeView('result');
  };

  const handleSaveToFridge = (items) => {
    const next = fridge.map((item) => ({ ...item }));
    let added = 0;
    let updated = 0;

    for (const item of items) {
      const name = item.name.trim();
      if (!name) continue;
      const index = next.findIndex((entry) => entry.name === name);
      if (index >= 0) {
        next[index] = { ...next[index], amount: item.amount, unit: item.unit };
        updated += 1;
      } else {
        next.push({ id: uid('ing'), name, amount: item.amount, unit: item.unit });
        added += 1;
      }
    }

    setFridge(next);
    setRecognized(null);
    setFridgeView('home');
    setTab('fridge');
    showToast(
      added > 0
        ? `재료 ${items.length}개를 내 냉장고에 저장했어요 (새로 ${added}개·갱신 ${updated}개)`
        : `재료 ${items.length}개를 내 냉장고에 저장했어요`,
    );
  };

  // --- 기능 2: 추천 요리 → 레시피 상세 → 요리 완료(재료 차감) ---
  const openRecipe = (recipeId) => setSelectedRecipeId(recipeId);

  const handleCook = (recipe) => {
    const { fridge: nextFridge, used } = cookRecipe(recipe, fridge);
    setFridge(nextFridge);
    setSelectedRecipeId(null);
    setTab('fridge');
    setFridgeView('home');
    showToast(
      used.length > 0
        ? `${recipe.name} 완성! ${withParticle(used.join(', '), '을')} 냉장고에서 뺐어요`
        : `${recipe.name} 완성!`,
    );
  };

  // --- 기능 3: 장보기 캡처 → 장바구니 분석 → 구매 후 추천 → 내 냉장고에 추가 ---
  const handleStartAnalysis = () => setShopView('analysis');

  const handlePurchase = () => {
    const foodCount = cart.filter((item) => item.isFood && item.mappedName.trim()).length;
    if (foodCount === 0) {
      showToast('추가할 식재료가 없어요. 상품을 재료로 바꿔 주세요.');
      return;
    }

    const nextFridge = mergeCartIntoFridge(fridge, cart);
    setFridge(nextFridge);
    setCart(INITIAL_CART.map((item) => ({ ...item })));
    setMall(null);
    setShopView('home');
    setSelectedRecipeId(null);
    setTab('fridge');
    setFridgeView('home');
    showToast(`장바구니 식재료 ${foodCount}개를 내 냉장고에 추가했어요`);
  };

  // --- 화면 선택 ---
  const selectedRecipe = selectedRecipeId
    ? RECIPES.find((recipe) => recipe.id === selectedRecipeId)
    : null;

  let screen;
  let showTabBar = false;

  if (selectedRecipe) {
    screen = (
      <RecipeDetail
        recipe={selectedRecipe}
        fridge={fridge}
        onBack={() => setSelectedRecipeId(null)}
        onCook={handleCook}
        onGoShop={goShopFromRecommend}
      />
    );
  } else if (tab === 'fridge') {
    if (fridgeView === 'camera') {
      screen = <CameraScreen onBack={() => setFridgeView('home')} onAnalyzed={handleAnalyzed} />;
    } else if (fridgeView === 'result') {
      screen = (
        <RecognizeResult
          items={recognized || []}
          onChange={setRecognized}
          onBack={() => setFridgeView('camera')}
          onSave={handleSaveToFridge}
        />
      );
    } else {
      screen = (
        <FridgeHome fridge={fridge} onOpenCamera={openCamera} onGoRecommend={goRecommendFromHome} />
      );
      showTabBar = true;
    }
  } else if (tab === 'recommend') {
    screen = (
      <RecommendScreen
        fridge={fridge}
        recommendTab={recommendTab}
        onTabChange={setRecommendTab}
        filters={filters}
        onFiltersChange={setFilters}
        onOpenRecipe={openRecipe}
        onGoShop={goShopFromRecommend}
      />
    );
    showTabBar = true;
  } else if (shopView === 'analysis') {
    screen = (
      <CartAnalysis
        cart={cart}
        onChange={setCart}
        onBack={() => setShopView('home')}
        onNext={() => setShopView('after')}
      />
    );
  } else if (shopView === 'after') {
    screen = (
      <AfterPurchase
        fridge={fridge}
        cart={cart}
        onBack={() => setShopView('analysis')}
        onOpenRecipe={openRecipe}
        onPurchase={handlePurchase}
        onAdjustCart={() => setShopView('analysis')}
      />
    );
  } else {
    screen = (
      <ShopHome mall={mall} onMallChange={setMall} onStartAnalysis={handleStartAnalysis} />
    );
    showTabBar = true;
  }

  return (
    <div className="app-shell">
      <div className="phone">
        {screen}
        {showTabBar && <TabBar tab={tab} onChange={changeTab} />}
        {toast && (
          <Toast
            key={toast.key}
            message={toast.message}
            raised={showTabBar}
            onDone={() => setToast(null)}
          />
        )}
      </div>
    </div>
  );
}
