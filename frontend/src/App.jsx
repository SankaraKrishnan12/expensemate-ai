import { useCallback, useEffect, useState } from 'react'
import './App.css'

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '')
const CATEGORIES = ['Food', 'Transport', 'Shopping', 'Bills', 'Health', 'Entertainment', 'Other']

function apiFetch(path, options = {}) {
  return fetch(`${API_URL}${path}`, { ...options, credentials: 'include' })
}

function getErrorMessage(detail, fallback) {
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => item?.msg || item).filter(Boolean)
    if (messages.length) return messages.join(', ')
  }
  return fallback
}

function localDateString(date = new Date()) {
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10)
}

function formatMoney(amount, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0)
}

function App() {
  const today = new Date()
  const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`
  const monthEnd = localDateString(new Date(today.getFullYear(), today.getMonth() + 1, 0))
  const monthName = today.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

  const [expenses, setExpenses] = useState([])
  const [authUser, setAuthUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', confirmPassword: '' })
  const [authSaving, setAuthSaving] = useState(false)
  const [authError, setAuthError] = useState('')
  const [activeTab, setActiveTab] = useState('overview')
  const [transactionsVersion, setTransactionsVersion] = useState(0)
  const [transactionResult, setTransactionResult] = useState({ version: -1, data: [], error: '' })
  const [goalResult, setGoalResult] = useState({ loaded: false, data: [], error: '' })
  const [goalForm, setGoalForm] = useState({ name: '', target_amount: '', currency: 'INR', target_date: '' })
  const [contributionAmounts, setContributionAmounts] = useState({})
  const [goalsSaving, setGoalsSaving] = useState(false)
  const [goalsError, setGoalsError] = useState('')
  const [goalsNotice, setGoalsNotice] = useState('')
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  )
  const [calendarResult, setCalendarResult] = useState({ month: '', expenses: [], error: '' })
  const [selectedCalendarDate, setSelectedCalendarDate] = useState('')
  const [summary, setSummary] = useState({ total: 0, by_category: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [entryMode, setEntryMode] = useState('describe')
  const [agentMessage, setAgentMessage] = useState('')
  const [form, setForm] = useState({
    amount: '',
    category: 'Food',
    description: '',
    expense_date: localDateString(),
    currency: 'INR',
  })

  const fetchExpenses = useCallback(async () => {
    const [expenseResponse, summaryResponse] = await Promise.all([
      apiFetch('/api/v1/expenses?limit=8'),
      apiFetch(`/api/v1/expenses/summary?start_date=${monthStart}&end_date=${monthEnd}`),
    ])
    if (!expenseResponse.ok || !summaryResponse.ok) {
      throw new Error('The API returned an error.')
    }
    const [expenseData, summaryData] = await Promise.all([
      expenseResponse.json(),
      summaryResponse.json(),
    ])
    return { expenseData, summaryData }
  }, [monthStart, monthEnd])

  const refreshExpenses = useCallback(async () => {
    try {
      const { expenseData, summaryData } = await fetchExpenses()
      setExpenses(expenseData)
      setSummary(summaryData)
      setTransactionsVersion((version) => version + 1)
      setError('')
    } catch {
      setError(`Could not connect to ExpenseMate API at ${API_URL}. Start the backend and refresh.`)
    } finally {
      setLoading(false)
    }
  }, [fetchExpenses])

  useEffect(() => {
    let cancelled = false
    apiFetch('/api/v1/auth/me')
      .then(async (response) => {
        if (!response.ok) return null
        return response.json()
      })
      .then((user) => {
        if (!cancelled) setAuthUser(user)
      })
      .catch(() => {
        if (!cancelled) setAuthUser(null)
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (activeTab !== 'transactions' || !authUser) return undefined
    let cancelled = false
    apiFetch('/api/v1/expenses?limit=500')
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load transactions.')
        return response.json()
      })
      .then((data) => {
        if (!cancelled) setTransactionResult({ version: transactionsVersion, data, error: '' })
      })
      .catch((loadError) => {
        if (!cancelled) setTransactionResult({ version: transactionsVersion, data: [], error: loadError.message })
      })
    return () => { cancelled = true }
  }, [activeTab, transactionsVersion, authUser])

  useEffect(() => {
    if (activeTab !== 'goals' || !authUser) return undefined
    let cancelled = false
    apiFetch('/api/v1/goals')
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load savings goals.')
        return response.json()
      })
      .then((data) => {
        if (!cancelled) setGoalResult({ loaded: true, data, error: '' })
      })
      .catch((loadError) => {
        if (!cancelled) setGoalResult({ loaded: true, data: [], error: loadError.message })
      })
    return () => { cancelled = true }
  }, [activeTab, authUser])

  useEffect(() => {
    let cancelled = false
    const year = calendarMonth.getFullYear()
    const month = calendarMonth.getMonth()
    const startDate = localDateString(new Date(year, month, 1))
    const endDate = localDateString(new Date(year, month + 1, 0))

    if (!authUser) return undefined
    apiFetch(`/api/v1/expenses?start_date=${startDate}&end_date=${endDate}&limit=500`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load expenses for this month.')
        return response.json()
      })
      .then((data) => {
        if (!cancelled) {
          setCalendarResult({ month: startDate, expenses: data, error: '' })
        }
      })
      .catch((loadError) => {
        if (!cancelled) setCalendarResult({ month: startDate, expenses: [], error: loadError.message })
      })

    return () => { cancelled = true }
  }, [calendarMonth, authUser])

  const calendarMonthKey = localDateString(calendarMonth)
  const calendarLoading = calendarResult.month !== calendarMonthKey
  const calendarError = calendarResult.month === calendarMonthKey ? calendarResult.error : ''
  const calendarExpenses = calendarResult.month === calendarMonthKey ? calendarResult.expenses : []
  const visibleTransactions = transactionResult.version === transactionsVersion ? transactionResult.data : []
  const transactionsLoading = transactionResult.version !== transactionsVersion
  const transactionsError = transactionsLoading ? '' : transactionResult.error
  const goalsLoading = !goalResult.loaded
  const goals = goalsLoading ? [] : goalResult.data
  const goalsErrorMessage = goalsLoading ? '' : goalResult.error
  const calendarExpensesByDate = calendarExpenses.reduce((groups, expense) => {
    groups[expense.expense_date] ||= []
    groups[expense.expense_date].push(expense)
    return groups
  }, {})
  const maxDailyExpenseCount = Math.max(
    1,
    ...Object.values(calendarExpensesByDate).map((dayExpenses) => dayExpenses.length),
  )
  const calendarDayCount = new Date(
    calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0,
  ).getDate()
  const calendarFirstWeekday = new Date(
    calendarMonth.getFullYear(), calendarMonth.getMonth(), 1,
  ).getDay()
  const calendarCellCount = Math.ceil((calendarFirstWeekday + calendarDayCount) / 7) * 7
  const calendarDays = Array.from({ length: calendarCellCount }, (_, index) => {
    const day = index - calendarFirstWeekday + 1
    return day > 0 && day <= calendarDayCount ? day : null
  })
  const calendarMonthName = calendarMonth.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  })

  useEffect(() => {
    let cancelled = false
    if (!authUser) return undefined
    fetchExpenses()
      .then(({ expenseData, summaryData }) => {
        if (!cancelled) {
          setExpenses(expenseData)
          setSummary(summaryData)
          setError('')
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(`Could not connect to ExpenseMate API at ${API_URL}. Start the backend and refresh.`)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [fetchExpenses, authUser])

  useEffect(() => {
    if (!selectedCalendarDate) return undefined
    function closeOnEscape(event) {
      if (event.key === 'Escape') setSelectedCalendarDate('')
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedCalendarDate])

  function updateForm(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  async function addExpense(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/v1/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      })
      if (!response.ok) {
        const detail = await response.json().catch(() => null)
        throw new Error(getErrorMessage(detail?.detail, 'Could not save this expense.'))
      }
      setForm((current) => ({
        ...current,
        amount: '',
        description: '',
        expense_date: localDateString(),
      }))
      setNotice('Expense added.')
      await refreshExpenses()
    } catch (submitError) {
      setError(submitError.message || `Could not connect to ExpenseMate API at ${API_URL}.`)
    } finally {
      setSaving(false)
    }
  }

  async function addExpenseFromMessage(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/v1/agent/expense`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: agentMessage }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(getErrorMessage(result?.detail, 'Could not process this expense.'))
      }
      setNotice(result.reply)
      setAgentMessage('')
      if (result.expense) await refreshExpenses()
    } catch (submitError) {
      setError(submitError.message || `Could not connect to ExpenseMate API at ${API_URL}.`)
    } finally {
      setSaving(false)
    }
  }

  async function createGoal(event) {
    event.preventDefault()
    setGoalsSaving(true)
    setGoalsError('')
    setGoalsNotice('')
    try {
      const response = await apiFetch(`/api/v1/goals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...goalForm,
          target_amount: Number(goalForm.target_amount),
          target_date: goalForm.target_date || null,
        }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(getErrorMessage(result?.detail, 'Could not create this goal.'))
      setGoalResult((current) => ({
        loaded: true,
        data: [result, ...current.data],
        error: '',
      }))
      setGoalForm({ name: '', target_amount: '', currency: 'INR', target_date: '' })
      setGoalsNotice('Savings goal created.')
    } catch (submitError) {
      setGoalsError(submitError.message || 'Could not create this goal.')
    } finally {
      setGoalsSaving(false)
    }
  }

  async function addGoalContribution(event, goal) {
    event.preventDefault()
    const amount = Number(contributionAmounts[goal.id])
    setGoalsSaving(true)
    setGoalsError('')
    setGoalsNotice('')
    try {
      const response = await apiFetch(`/api/v1/goals/${goal.id}/contributions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(getErrorMessage(result?.detail, 'Could not add these savings.'))
      setGoalResult((current) => ({
        ...current,
        loaded: true,
        data: current.data.map((item) => item.id === goal.id ? result : item),
      }))
      setContributionAmounts((current) => ({ ...current, [goal.id]: '' }))
      setGoalsNotice(`Added ${formatMoney(amount, goal.currency)} to ${goal.name}.`)
    } catch (submitError) {
      setGoalsError(submitError.message || 'Could not add these savings.')
    } finally {
      setGoalsSaving(false)
    }
  }

  async function submitAuth(event) {
    event.preventDefault()
    setAuthSaving(true)
    setAuthError('')
    const isSignUp = authMode === 'signup'
    try {
      const response = await apiFetch(`/api/v1/auth/${isSignUp ? 'signup' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: authForm.email,
          password: authForm.password,
          ...(isSignUp ? {
            name: authForm.name,
            confirm_password: authForm.confirmPassword,
          } : {}),
        }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(getErrorMessage(result?.detail, 'Could not authenticate.'))
      setAuthUser(result)
      setAuthForm({ name: '', email: '', password: '', confirmPassword: '' })
      setAuthError('')
      setActiveTab('overview')
      setLoading(true)
    } catch (submitError) {
      setAuthError(submitError.message || 'Could not authenticate.')
    } finally {
      setAuthSaving(false)
    }
  }

  async function logOut() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {})
    setAuthUser(null)
    setAuthMode('login')
    setExpenses([])
    setSummary({ total: 0, by_category: [] })
    setCalendarResult({ month: '', expenses: [], error: '' })
    setTransactionResult({ version: -1, data: [], error: '' })
    setGoalResult({ loaded: false, data: [], error: '' })
  }

  if (authLoading) return <div className="auth-loading">Loading your workspace...</div>

  if (!authUser) return (
    <main className="auth-shell">
      <section className="auth-card">
        <a className="brand auth-brand" href="#top" aria-label="ExpenseMate home">
          <span className="brand-mark">e</span>
          <span>expense<span className="brand-light">mate</span></span>
        </a>
        <div className="eyebrow">PERSONAL FINANCE</div>
        <h1>{authMode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-subtitle">{authMode === 'signup' ? 'Sign up to start managing your expenses and savings goals.' : 'Log in to continue to your workspace.'}</p>
        <form className="expense-form auth-form" onSubmit={submitAuth}>
          {authMode === 'signup' && <label>Your name
            <input autoComplete="name" value={authForm.name} onChange={(event) => setAuthForm((current) => ({ ...current, name: event.target.value }))} maxLength="120" required />
          </label>}
          <label>Email
            <input type="email" autoComplete="email" value={authForm.email} onChange={(event) => setAuthForm((current) => ({ ...current, email: event.target.value }))} required />
          </label>
          <label>Password
            <input type="password" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} minLength="8" maxLength="128" value={authForm.password} onChange={(event) => setAuthForm((current) => ({ ...current, password: event.target.value }))} required />
          </label>
          {authMode === 'signup' && <label>Confirm password
            <input type="password" autoComplete="new-password" minLength="8" maxLength="128" value={authForm.confirmPassword} onChange={(event) => setAuthForm((current) => ({ ...current, confirmPassword: event.target.value }))} required />
          </label>}
          {authError && <p className="alert" role="alert">{authError}</p>}
          <button className="submit-button" type="submit" disabled={authSaving}>{authSaving ? 'Please wait...' : authMode === 'signup' ? 'Sign up' : 'Log in'}</button>
        </form>
        <p className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to ExpenseMate?'}
          <button type="button" onClick={() => { setAuthMode(authMode === 'signup' ? 'login' : 'signup'); setAuthError('') }}>{authMode === 'signup' ? 'Log in' : 'Sign up'}</button>
        </p>
      </section>
    </main>
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="ExpenseMate home">
          <span className="brand-mark">e</span>
          <span>expense<span className="brand-light">mate</span></span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <nav className="workspace-tabs" role="tablist" aria-label="Workspace views">
          <button type="button" role="tab" aria-selected={activeTab === 'overview'} className={`nav-item${activeTab === 'overview' ? ' active' : ''}`} onClick={() => setActiveTab('overview')}>Overview</button>
          <button type="button" role="tab" aria-selected={activeTab === 'calendar'} className={`nav-item${activeTab === 'calendar' ? ' active' : ''}`} onClick={() => setActiveTab('calendar')}>Calendar</button>
          <button type="button" role="tab" aria-selected={activeTab === 'goals'} className={`nav-item${activeTab === 'goals' ? ' active' : ''}`} onClick={() => setActiveTab('goals')}>Goals</button>
          <button type="button" role="tab" aria-selected={activeTab === 'transactions'} className={`nav-item${activeTab === 'transactions' ? ' active' : ''}`} onClick={() => setActiveTab('transactions')}>Transactions</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="tip-icon">✦</div>
          <p className="tip-title">Small steps add up.</p>
          <p className="tip-copy">Keep track of today, feel clearer about tomorrow.</p>
        </div>
        <div className="profile"><div className="avatar">{authUser.name.slice(0, 1).toUpperCase()}</div><div className="profile-details"><b>{authUser.name}</b><small>{authUser.email}</small></div></div>
      </aside>

      <main id="top" className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {activeTab[0].toUpperCase() + activeTab.slice(1)}</div>
          <div className="topbar-right"><span className="status-dot" /> Your finances, at a glance <button className="topbar-logout" type="button" onClick={logOut}>Log out</button></div>
        </header>

        <section id="overview" className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">PERSONAL FINANCE</div>
              <h1>{activeTab === 'calendar' ? 'Your spending, day by day.' : activeTab === 'goals' ? 'Save toward something.' : activeTab === 'transactions' ? 'Your transactions.' : 'Your money, in focus.'}</h1>
              <p className="subheading">{activeTab === 'calendar' ? 'Explore your expense activity by date.' : activeTab === 'goals' ? 'Set a target and watch your savings grow.' : activeTab === 'transactions' ? 'Review your spending history.' : 'A clear picture of where it’s going.'}</p>
            </div>
            <div className="period-pill"><span className="calendar-icon">▦</span>{activeTab === 'calendar' ? calendarMonthName : monthName}</div>
          </div>

          {error && <div className="alert" role="alert">{error}</div>}

          {activeTab === 'overview' && <div className="overview-grid">
            <section className="summary-card">
              <div className="summary-top"><span className="card-label">TOTAL SPENT THIS MONTH</span><span className="summary-icon">↗</span></div>
              <div className="summary-value">{loading ? '—' : formatMoney(summary.total, summary.currency)}</div>
              <div className="summary-caption">Across {summary.by_category?.length || 0} spending categories</div>
              <div className="summary-rule" />
              <div className="summary-foot"><span className="summary-foot-dot" /> Updated from your transactions</div>
              <div className="summary-decoration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </section>

            <section className="count-card">
              <div className="summary-top"><span className="card-label">RECENT ACTIVITY</span><span className="activity-icon">⌁</span></div>
              <div className="count-value">{loading ? '—' : expenses.length}</div>
              <div className="summary-caption">Latest transactions</div>
              <a className="text-link" href="#transactions">View activity <span>→</span></a>
            </section>
          </div>}

          {activeTab === 'goals' && <div className="goals-layout">
            <section className="panel goals-list-panel">
              <div className="panel-heading"><div><h2>Your savings goals</h2><p>Progress updates as you add savings</p></div><span className="count-pill">{goals.length} goals</span></div>
              {goalsErrorMessage ? <div className="calendar-empty" role="alert">{goalsErrorMessage}</div> : goalsLoading ? (
                <div className="empty-state">Loading your goals...</div>
              ) : goals.length ? (
                <div className="goal-list">
                  {goals.map((goal) => {
                    const progress = Math.min(100, (Number(goal.saved_amount) / Number(goal.target_amount)) * 100)
                    const remaining = Math.max(0, Number(goal.target_amount) - Number(goal.saved_amount))
                    return (
                      <article className="goal-card" key={goal.id}>
                        <div className="goal-card-heading">
                          <div><h3>{goal.name}</h3><p>{goal.target_date ? `Target ${formatFullDate(goal.target_date)}` : 'No target date'}</p></div>
                          <span className="goal-percent">{Math.round(progress)}%</span>
                        </div>
                        <div className="goal-progress-track" role="progressbar" aria-label={`${goal.name} progress`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress)}>
                          <div className="goal-progress-fill" style={{ width: `${progress}%` }} />
                        </div>
                        <div className="goal-amounts"><span><b>{formatMoney(goal.saved_amount, goal.currency)}</b> saved</span><span>of {formatMoney(goal.target_amount, goal.currency)}</span></div>
                        <p className="goal-remaining">{remaining ? `${formatMoney(remaining, goal.currency)} left to reach your goal` : 'Goal achieved!'}</p>
                        <form className="goal-contribution-form" onSubmit={(event) => addGoalContribution(event, goal)}>
                          <label htmlFor={`contribution-${goal.id}`}>Add savings</label>
                          <input id={`contribution-${goal.id}`} type="number" min="0.01" step="0.01" placeholder="Amount" value={contributionAmounts[goal.id] || ''} onChange={(event) => setContributionAmounts((current) => ({ ...current, [goal.id]: event.target.value }))} required />
                          <button type="submit" disabled={goalsSaving}>Add</button>
                        </form>
                      </article>
                    )
                  })}
                </div>
              ) : <div className="empty-state"><b>No savings goals yet</b><span>Create a goal to start tracking your progress.</span></div>}
            </section>

            <section className="panel goal-form-panel">
              <div className="panel-heading"><div><h2>Create a goal</h2><p>Give your savings a clear target</p></div><span className="add-symbol">+</span></div>
              <form className="expense-form" onSubmit={createGoal}>
                <label>Goal name
                  <input value={goalForm.name} onChange={(event) => setGoalForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. New laptop" maxLength="120" required />
                </label>
                <div className="form-row">
                  <label>Target amount
                    <input type="number" min="0.01" step="0.01" value={goalForm.target_amount} onChange={(event) => setGoalForm((current) => ({ ...current, target_amount: event.target.value }))} placeholder="0.00" required />
                  </label>
                  <label>Currency
                    <input value={goalForm.currency} onChange={(event) => setGoalForm((current) => ({ ...current, currency: event.target.value.toUpperCase() }))} minLength="3" maxLength="3" pattern="[A-Za-z]{3}" required />
                  </label>
                </div>
                <label>Target date (optional)
                  <input type="date" value={goalForm.target_date} onChange={(event) => setGoalForm((current) => ({ ...current, target_date: event.target.value }))} />
                </label>
                {goalsError && <p className="alert" role="alert">{goalsError}</p>}
                {goalsNotice && <p className="success-message" role="status">{goalsNotice}</p>}
                <button className="submit-button" type="submit" disabled={goalsSaving}>{goalsSaving ? 'Saving...' : 'Create savings goal'}</button>
              </form>
            </section>
          </div>}

          {activeTab === 'calendar' && <div className="calendar-layout"><section id="calendar" className="panel calendar-panel">
            <div className="panel-heading calendar-heading">
              <div><h2>Expense calendar</h2><p>More color means more expenses that day</p></div>
              <div className="calendar-controls">
                <button type="button" aria-label="Previous month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>?</button>
                <b>{calendarMonthName}</b>
                <button type="button" aria-label="Next month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}>?</button>
                <button type="button" className="calendar-today" onClick={() => setCalendarMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button>
              </div>
            </div>
            {calendarError ? (
              <div className="calendar-empty" role="alert">{calendarError}</div>
            ) : (
              <div className="calendar-scroll">
                <div className="calendar-grid">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((weekday) => (
                    <div className="calendar-weekday" key={weekday}>{weekday}</div>
                  ))}
                  {calendarDays.map((day, index) => {
                    const date = day
                      ? localDateString(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day))
                      : null
                    const dayExpenses = date ? calendarExpensesByDate[date] || [] : []
                    if (!day) return <div className="calendar-day calendar-day-empty" key={`empty-${index}`} />

                    const intensity = dayExpenses.length
                      ? Math.ceil((dayExpenses.length / maxDailyExpenseCount) * 4)
                      : 0
                    return (
                      <button
                        className={`calendar-day calendar-heat-${intensity}`}
                        key={date}
                        type="button"
                        onClick={() => setSelectedCalendarDate(date)}
                        aria-label={`${formatDate(date)}, ${dayExpenses.length} expenses`}
                        title={`${formatDate(date)} · ${dayExpenses.length} expenses`}
                      >
                        <span className="calendar-day-number">{day}</span>
                        {!calendarLoading && dayExpenses.length > 0 && (
                          <span className="calendar-day-count">{dayExpenses.length}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
                <div className="calendar-legend" aria-label="Expense activity scale">
                  <span>Less</span><i className="calendar-heat-0" /><i className="calendar-heat-1" />
                  <i className="calendar-heat-2" /><i className="calendar-heat-3" />
                  <i className="calendar-heat-4" /><span>More</span>
                </div>
              </div>
            )}
          </section>
          <aside className="panel month-activity-panel">
            <div className="panel-heading"><div><h2>Month at a glance</h2><p>{calendarMonthName}</p></div></div>
            <div className="month-activity-summary">
              <span className="card-label">EXPENSE ENTRIES</span>
              <b>{calendarLoading ? '—' : calendarExpenses.length}</b>
              <span className="summary-caption">{calendarExpenses.length === 1 ? 'expense this month' : 'expenses this month'}</span>
            </div>
            <div className="month-activity-list">
              {calendarLoading ? <div className="empty-state">Loading this month…</div> : calendarExpenses.length ? (
                calendarExpenses.slice(0, 8).map((expense) => (
                  <button className="month-activity-row" type="button" key={expense.id} onClick={() => setSelectedCalendarDate(expense.expense_date)}>
                    <span className="month-activity-date">{formatDate(expense.expense_date)}</span>
                    <span className="month-activity-description">{expense.description}</span>
                    <b>{formatMoney(expense.amount, expense.currency)}</b>
                  </button>
                ))
              ) : <div className="empty-state">No expenses this month.</div>}
            </div>
          </aside></div>}

          {activeTab === 'calendar' && selectedCalendarDate && (
            <div className="expense-popover">
              <button
                className="expense-popover-backdrop"
                type="button"
                aria-label="Close expense details"
                onClick={() => setSelectedCalendarDate('')}
              />
              <section className="expense-popover-card" role="dialog" aria-modal="true" aria-labelledby="expense-popover-title">
                <header className="expense-popover-heading">
                  <div>
                    <h2 id="expense-popover-title">Expenses on {formatFullDate(selectedCalendarDate)}</h2>
                    <p>{(calendarExpensesByDate[selectedCalendarDate] || []).length} expenses</p>
                  </div>
                  <button type="button" aria-label="Close" onClick={() => setSelectedCalendarDate('')}>×</button>
                </header>
                <div className="expense-popover-list">
                  {(calendarExpensesByDate[selectedCalendarDate] || []).length ? (
                    calendarExpensesByDate[selectedCalendarDate].map((expense) => (
                      <article className="expense-popover-row" key={expense.id}>
                        <div className={`category-icon category-${expense.category.toLowerCase()}`}>
                          {categorySymbol(expense.category)}
                        </div>
                        <div className="transaction-info">
                          <b>{expense.description}</b>
                          <span>{expense.category}</span>
                        </div>
                        <div className="transaction-amount">{formatMoney(expense.amount, expense.currency)}</div>
                      </article>
                    ))
                  ) : (
                    <div className="calendar-empty">No expenses on this day.</div>
                  )}
                </div>
              </section>
            </div>
          )}

          {(activeTab === 'overview' || activeTab === 'transactions') && <div className="content-grid">
            <section id="transactions" className="panel transactions-panel">
              <div className="panel-heading">
                <div><h2>{activeTab === 'transactions' ? 'All transactions' : 'Recent transactions'}</h2><p>{activeTab === 'transactions' ? 'Your full spending history' : 'Your latest spending activity'}</p></div>
                <span className="count-pill">{activeTab === 'transactions' ? `${visibleTransactions.length} shown` : `${expenses.length} shown`}</span>
              </div>
              {activeTab === 'transactions' && transactionsError ? (
                <div className="calendar-empty" role="alert">{transactionsError}</div>
              ) : (activeTab === 'transactions' ? transactionsLoading : loading) ? (
                <div className="empty-state">Loading your transactions…</div>
              ) : (activeTab === 'transactions' ? visibleTransactions : expenses).length === 0 ? (
                <div className="empty-state"><span className="empty-icon">＋</span><b>No expenses yet</b><span>Add your first expense to get started.</span></div>
              ) : (
                <div className="transaction-list">
                  {(activeTab === 'transactions' ? visibleTransactions : expenses).map((expense) => (
                    <article className="transaction-row" key={expense.id}>
                      <div className={`category-icon category-${expense.category.toLowerCase()}`}>{categorySymbol(expense.category)}</div>
                      <div className="transaction-info"><b>{expense.description}</b><span>{expense.category} <i>·</i> {formatDate(expense.expense_date)}</span></div>
                      <div className="transaction-amount">−{formatMoney(expense.amount, expense.currency)}</div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="panel add-panel">
              <div className="panel-heading add-heading"><div><div className="eyebrow">QUICK ENTRY</div><h2>Add an expense</h2><p>Keep the details simple. You can add more later.</p></div><span className="add-symbol">＋</span></div>
              <div className="entry-tabs" role="tablist" aria-label="Expense entry method">
                <button type="button" role="tab" aria-selected={entryMode === 'describe'} className={entryMode === 'describe' ? 'selected' : ''} onClick={() => { setEntryMode('describe'); setNotice('') }}>Describe it</button>
                <button type="button" role="tab" aria-selected={entryMode === 'manual'} className={entryMode === 'manual' ? 'selected' : ''} onClick={() => { setEntryMode('manual'); setNotice('') }}>Manual entry</button>
              </div>
              {entryMode === 'describe' ? (
                <form onSubmit={addExpenseFromMessage} className="expense-form">
                  <label>Tell me what you spent
                    <textarea name="message" value={agentMessage} onChange={(event) => setAgentMessage(event.target.value)} placeholder="I spent ₹250 on lunch today" maxLength="1000" rows="3" required />
                  </label>
                  <p className="privacy-note">Your message is sent to Groq to identify the expense details.</p>
                  {notice && <p className="success-message" role="status">✓ {notice}</p>}
                  <button className="submit-button" type="submit" disabled={saving}>{saving ? 'Thinking…' : 'Add expense with AI'} <span>✦</span></button>
                </form>
              ) : (
              <form onSubmit={addExpense} className="expense-form">
                <label>What was it for?
                  <input name="description" value={form.description} onChange={updateForm} placeholder="e.g. Lunch with friends" maxLength="255" required />
                </label>
                <div className="form-row">
                  <label>Amount
                    <div className="amount-input"><span>₹</span><input name="amount" type="number" min="0.01" step="0.01" value={form.amount} onChange={updateForm} placeholder="0.00" required /></div>
                  </label>
                  <label>Category
                    <select name="category" value={form.category} onChange={updateForm}>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select>
                  </label>
                </div>
                <label>Date
                  <input name="expense_date" type="date" value={form.expense_date} onChange={updateForm} required />
                </label>
                {notice && <p className="success-message" role="status">✓ {notice}</p>}
                <button className="submit-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add expense'} <span>→</span></button>
              </form>
              )}
            </section>
          </div>}
          <footer className="footer-note"><span>✦</span> One expense at a time. You’re doing great.</footer>
        </section>
      </main>
    </div>
  )
}

function categorySymbol(category) {
  return { Food: '◒', Transport: '↗', Shopping: '◇', Bills: '▤', Health: '＋', Entertainment: '♫', Other: '•' }[category] || '•'
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

function formatFullDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}

export default App
