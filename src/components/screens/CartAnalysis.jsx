import { useState } from 'react';
import Sheet from '../Sheet.jsx';
import { formatQty } from '../../lib/helpers.js';

export default function CartAnalysis({ cart, onChange, onBack, onNext }) {
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ mappedName: '', isFood: true });
  const [error, setError] = useState('');

  const foodCount = cart.filter((item) => item.isFood && item.mappedName.trim()).length;
  const editing = cart.find((item) => item.id === editingId) || null;

  const open = (item) => {
    setEditingId(item.id);
    setForm({ mappedName: item.mappedName || '', isFood: item.isFood });
    setError('');
  };

  const close = () => setEditingId(null);

  const save = () => {
    const mappedName = form.mappedName.trim();
    if (form.isFood && !mappedName) {
      setError('재료 이름을 입력해 주세요.');
      return;
    }
    // 식재료가 아님으로 바꿔도 이전에 매핑해 둔 재료 이름은 저장해 두어,
    // 다시 식재료로 되돌릴 때 이름을 새로 입력하지 않아도 되게 합니다.
    onChange(
      cart.map((item) =>
        item.id === editingId
          ? { ...item, isFood: form.isFood, mappedName: mappedName || item.mappedName }
          : item,
      ),
    );
    setEditingId(null);
  };

  return (
    <>
      <div className="screen">
        <div className="screen-body">
          <div className="detail-header">
            <button type="button" className="back-btn" onClick={onBack} aria-label="뒤로 가기">
              <span className="back-chevron" aria-hidden="true">
                ‹
              </span>
              <span>장바구니 분석</span>
            </button>
          </div>

          <h1 className="result-title">
            상품 {cart.length}개에서 식재료 {foodCount}개를 찾았어요
          </h1>
          <p className="result-sub">상품명을 재료 이름으로 바꿨어요. 틀리면 눌러서 고쳐 주세요.</p>

          <div className="list-stack cart-list">
            {cart.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`cart-row ${item.isFood ? '' : 'excluded'}`}
                onClick={() => open(item)}
              >
                <span className="cart-product">{item.product}</span>
                {item.isFood ? (
                  <span className="cart-map">→ {item.mappedName || '재료 없음'}</span>
                ) : (
                  <span className="cart-none">식재료 아님</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="screen-footer">
          <button type="button" className="btn-primary" onClick={onNext}>
            이 재료로 만들 수 있는 요리 보기
          </button>
        </div>
      </div>

      {editing && (
        <Sheet title="이 상품을 어떤 재료로 바꿀까요?" onClose={close}>
          <div className="sheet-product">{editing.product}</div>

          <div className="field">
            <label htmlFor="map-name">재료 이름</label>
            <input
              id="map-name"
              className="input"
              value={form.mappedName}
              disabled={!form.isFood}
              onChange={(event) => setForm((f) => ({ ...f, mappedName: event.target.value }))}
              placeholder="예: 대파"
              autoFocus
            />
          </div>

          <label className="check-row">
            <input
              type="checkbox"
              checked={!form.isFood}
              onChange={(event) => setForm((f) => ({ ...f, isFood: !event.target.checked }))}
            />
            <span>식재료가 아니에요 (예: 주방세제, 생활용품)</span>
          </label>

          {form.isFood && form.mappedName.trim() && (
            <div className="sheet-hint">
              내 냉장고에 추가되면{' '}
              <b>
                {form.mappedName.trim()} {formatQty(editing.addAmount, editing.addUnit)}
              </b>
              이 들어가요.
            </div>
          )}

          {error && <div className="form-error">{error}</div>}

          <div className="sheet-actions">
            <button type="button" className="btn-ghost" onClick={close}>
              취소
            </button>
            <button type="button" className="btn-primary flex-1" onClick={save}>
              저장
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
