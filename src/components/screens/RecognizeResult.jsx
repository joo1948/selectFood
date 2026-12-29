import { useState } from 'react';
import Sheet from '../Sheet.jsx';
import { formatQty, uid } from '../../lib/helpers.js';

export default function RecognizeResult({ items, onChange, onBack, onSave }) {
  const [sheet, setSheet] = useState(null); // { mode: 'edit' | 'add', id?: string }
  const [form, setForm] = useState({ name: '', amount: '1', unit: '개' });
  const [error, setError] = useState('');

  const openEdit = (item) => {
    setSheet({ mode: 'edit', id: item.id });
    setForm({ name: item.name, amount: String(item.amount), unit: item.unit });
    setError('');
  };

  const openAdd = () => {
    setSheet({ mode: 'add' });
    setForm({ name: '', amount: '1', unit: '개' });
    setError('');
  };

  const closeSheet = () => setSheet(null);

  const submit = () => {
    const name = form.name.trim();
    const amount = Number(form.amount);
    const unit = form.unit.trim() || '개';

    if (!name) {
      setError('재료 이름을 입력해 주세요.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('수량은 0보다 큰 숫자로 입력해 주세요.');
      return;
    }

    if (sheet.mode === 'edit') {
      onChange(
        items.map((item) =>
          item.id === sheet.id ? { ...item, name, amount, unit, needsCheck: false } : item,
        ),
      );
    } else {
      onChange([...items, { id: uid('rec'), name, amount, unit, needsCheck: false }]);
    }
    setSheet(null);
  };

  const remove = () => {
    if (sheet?.mode !== 'edit') return;
    onChange(items.filter((item) => item.id !== sheet.id));
    setSheet(null);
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
              <span>인식 결과 확인</span>
            </button>
          </div>

          <h1 className="result-title">재료 {items.length}개를 찾았어요</h1>
          <p className="result-sub">틀린 재료는 눌러서 고치거나 지워 주세요.</p>

          <div className="list-stack">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="item-row item-row-btn"
                onClick={() => openEdit(item)}
              >
                <span className="item-dot" aria-hidden="true" />
                <span className="item-name">{item.name}</span>
                {item.needsCheck && <span className="badge-check">확인 필요</span>}
                <span className="item-qty">{formatQty(item.amount, item.unit)}</span>
              </button>
            ))}
          </div>

          {items.length === 0 && (
            <div className="empty-inline">인식된 재료가 없어요. 아래에서 직접 추가해 보세요.</div>
          )}

          <button type="button" className="add-link" onClick={openAdd}>
            + 재료 직접 추가
          </button>
        </div>

        <div className="screen-footer">
          <button
            type="button"
            className="btn-primary"
            disabled={items.length === 0}
            onClick={() => onSave(items)}
          >
            내 냉장고에 저장
          </button>
        </div>
      </div>

      {sheet && (
        <Sheet title={sheet.mode === 'edit' ? '재료 고치기' : '재료 추가'} onClose={closeSheet}>
          <div className="field">
            <label htmlFor="rec-name">재료 이름</label>
            <input
              id="rec-name"
              className="input"
              value={form.name}
              onChange={(event) => setForm((f) => ({ ...f, name: event.target.value }))}
              placeholder="예: 두부"
              autoFocus
            />
          </div>
          <div className="row-2">
            <div className="field">
              <label htmlFor="rec-amount">수량</label>
              <input
                id="rec-amount"
                className="input"
                type="number"
                min="0.1"
                step="any"
                inputMode="decimal"
                value={form.amount}
                onChange={(event) => setForm((f) => ({ ...f, amount: event.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="rec-unit">단위</label>
              <input
                id="rec-unit"
                className="input"
                list="rec-unit-options"
                value={form.unit}
                onChange={(event) => setForm((f) => ({ ...f, unit: event.target.value }))}
                placeholder="개"
              />
              <datalist id="rec-unit-options">
                <option value="개" />
                <option value="모" />
                <option value="단" />
                <option value="팩" />
                <option value="통" />
                <option value="g" />
                <option value="ml" />
              </datalist>
            </div>
          </div>

          {error && <div className="form-error">{error}</div>}

          <div className="sheet-actions">
            {sheet.mode === 'edit' && (
              <button type="button" className="btn-ghost danger" onClick={remove}>
                삭제
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={closeSheet}>
              취소
            </button>
            <button type="button" className="btn-primary flex-1" onClick={submit}>
              저장
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
