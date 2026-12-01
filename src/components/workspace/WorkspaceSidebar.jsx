import { useEffect, useState } from 'react'

const NAVIGATION_ITEMS = [
  { view: 'schedule', icon: '▤', label: 'Build Schedule' },
  { view: 'conflicts', icon: '⚠', label: 'Review Conflicts' },
  { view: 'saved', icon: '▣', label: 'Schedule Drafts' },
]

const DATA_MANAGEMENT_ITEMS = [
  { tab: 'offerings', icon: '▧', label: 'Course Offerings' },
  { tab: 'instructors', icon: '◉', label: 'Instructors' },
  { tab: 'rooms', icon: '▱', label: 'Rooms' },
  { tab: 'constraints', icon: '⚙', label: 'Constraints' },
  { tab: 'import', icon: '⇧', label: 'Import Spreadsheet' },
  { tab: 'semesters', icon: '▣', label: 'Semesters' },
]

export default function WorkspaceSidebar({
  view,
  planningTab,
  conflictCount,
  isConnected,
  isMobileMenuOpen,
  mobileMenuToggleRef,
  onToggleMobileMenu,
  onNavigate,
  onOpenPlanningTab,
  onOpenSavedDrafts,
}) {
  const [isDataMenuOpen, setIsDataMenuOpen] = useState(view === 'planning')

  useEffect(() => {
    setIsDataMenuOpen(view === 'planning')
  }, [view])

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
        <div className={`sidebar-data-group${view === 'planning' ? ' is-active' : ''}`}>
          <button
            className="sidebar-data-toggle"
            type="button"
            aria-expanded={isDataMenuOpen}
            aria-controls="data-management-menu"
            onClick={() => setIsDataMenuOpen((open) => !open)}
          >
            <span className="sidebar-data-title"><span aria-hidden="true">▦</span> Planning Inputs</span>
            <span className="sidebar-data-chevron" aria-hidden="true">{isDataMenuOpen ? '⌄' : '›'}</span>
          </button>
          {isDataMenuOpen && (
            <div className="sidebar-data-submenu" id="data-management-menu" aria-label="Data management sections">
              {DATA_MANAGEMENT_ITEMS.map((item) => {
                const isActive = view === 'planning' && planningTab === item.tab
                return (
                  <button
                    key={item.tab}
                    type="button"
                    className={isActive ? 'active' : ''}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onOpenPlanningTab(item.tab)}
                  >
                    <span className="sidebar-data-submenu-icon" aria-hidden="true">{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        {NAVIGATION_ITEMS.map((item) => {
          const isActive = item.view === 'courses'
            ? view === 'planning' && planningTab === 'offerings'
            : item.view === 'planning'
              ? view === 'planning' && planningTab !== 'offerings'
              : view === item.view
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
