const TABS = [
  { id: 'fridge', label: '냉장고' },
  { id: 'recommend', label: '추천' },
  { id: 'shop', label: '장보기' },
];

export default function TabBar({ tab, onChange }) {
  return (
    <nav className="tabbar" aria-label="하단 메뉴">
      {TABS.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`tab ${active ? 'active' : ''}`}
            onClick={() => onChange(item.id)}
            aria-current={active ? 'page' : undefined}
          >
            <span className="tab-dot" aria-hidden="true" />
            <span className="tab-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
