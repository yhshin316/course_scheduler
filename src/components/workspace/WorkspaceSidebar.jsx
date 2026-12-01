const NAVIGATION_ITEMS = [
  { view: 'planning', icon: '▦', label: 'Planning Workspace' },
  { view: 'schedule', icon: '▤', label: 'Schedule Builder' },
  { view: 'conflicts', icon: '⚠', label: 'Conflict Review' },
  { view: 'saved', icon: '▣', label: 'Saved Drafts' },
]

export default function WorkspaceSidebar({
  view,
  conflictCount,
  isConnected,
  isMobileMenuOpen,
  mobileMenuToggleRef,
  onToggleMobileMenu,
  onNavigate,
  onOpenSavedDrafts,
}) {
  function handleNavigation(item) {
    if (item.view === 'saved') {
      onOpenSavedDrafts()
      return
    }

    onNavigate(item.view)
  }

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/schedulespark-logo.svg" alt="ScheduleSpark" />
        <small>Academic scheduling workspace</small>
      </div>

      <button
        ref={mobileMenuToggleRef}
        id="mobile-navigation-toggle"
        className="mobile-nav-toggle"
        type="button"
        aria-expanded={isMobileMenuOpen}
        aria-controls="workspace-navigation"
        onClick={onToggleMobileMenu}
      >
        <span
          className={`hamburger-icon${isMobileMenuOpen ? ' is-open' : ''}`}
          aria-hidden="true"
        >
          <i />
          <i />
          <i />
        </span>
        <span>{isMobileMenuOpen ? 'Close menu' : 'Menu'}</span>
      </button>

      <nav
        id="workspace-navigation"
        className={isMobileMenuOpen ? 'is-open' : ''}
        aria-label="Workspace sections"
      >
        {NAVIGATION_ITEMS.map((item) => {
          const isActive = view === item.view
          return (
            <button
              key={item.view}
              className={isActive ? 'active' : ''}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleNavigation(item)}
            >
              {item.icon} <span>{item.label}</span>
              {item.view === 'conflicts' && conflictCount > 0 && (
                <em>{conflictCount}</em>
              )}
            </button>
          )
        })}
      </nav>

      <div className="connection">
        <i className={isConnected ? 'online' : ''} />
        {isConnected ? 'API connected' : 'API not connected'}
      </div>
    </aside>
  )
}
