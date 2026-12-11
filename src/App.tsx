import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import CompletionOverlay, { type CompletionInfo } from './CompletionOverlay'
import { playCompletionSound, unlockAudio } from './sounds'

type TimerMode = 'focus' | 'shortBreak' | 'longBreak'
type ThemeMode = 'light' | 'dark' | 'auto'

const modeLabels: Record<TimerMode, string> = {
  focus: 'Deep Work',
  shortBreak: 'Short Break',
  longBreak: 'Long Break',
}

const INITIAL_DURATIONS: Record<TimerMode, number> = {
  focus: 50,
  shortBreak: 10,
  longBreak: 20,
}

const LONG_BREAK_EVERY = 4
const STORAGE_KEY = 'deepwork-timer-state-v1'

const getSystemTheme = (): Exclude<ThemeMode, 'auto'> => {
  if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

const cycleThemePreference = (current: ThemeMode): ThemeMode => {
  if (current === 'light') {
    return 'dark'
  }
  if (current === 'dark') {
    return 'auto'
  }
  return 'light'
}

const formatTime = (seconds: number) => {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

type PersistedState = {
  mode: TimerMode
  durations: Record<TimerMode, number>
  timeLeft: number
  completedFocusSessions: number
  isRunning: boolean
  targetTime: number | null
  soundEnabled: boolean
  theme: ThemeMode
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const isEditableElement = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

const showCompletionNotification = (title: string, body: string) => {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/favicon.svg' })
    }
  } catch {
    // Notifications are optional.
  }
}

function App() {
  const [mode, setMode] = useState<TimerMode>('focus')
  const [isRunning, setIsRunning] = useState(false)
  const [durations, setDurations] = useState(INITIAL_DURATIONS)
  const [timeLeft, setTimeLeft] = useState(INITIAL_DURATIONS.focus * 60)
  const [completedFocusSessions, setCompletedFocusSessions] = useState(0)
  const [targetTime, setTargetTime] = useState<number | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [theme, setTheme] = useState<ThemeMode>('auto')
  const [systemTheme, setSystemTheme] = useState<Exclude<ThemeMode, 'auto'>>(getSystemTheme)
  const [hasHydrated, setHasHydrated] = useState(false)
  const [isSessionAdvancing, setIsSessionAdvancing] = useState(false)
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const audioUnlockedRef = useRef(false)
  const [completion, setCompletion] = useState<CompletionInfo | null>(null)
  const [ringBurst, setRingBurst] = useState(false)

  const modeDurationSeconds = durations[mode] * 60

  useEffect(() => {
    try {
      const rawValue = window.localStorage.getItem(STORAGE_KEY)
      if (!rawValue) {
        setHasHydrated(true)
        return
      }

      const parsed = JSON.parse(rawValue) as Partial<PersistedState>
      if (!parsed.mode || !parsed.durations || typeof parsed.timeLeft !== 'number') {
        setHasHydrated(true)
        return
      }

      setMode(parsed.mode)
      setDurations(parsed.durations)
      setCompletedFocusSessions(parsed.completedFocusSessions ?? 0)
      setSoundEnabled(parsed.soundEnabled ?? true)
      setTheme(parsed.theme ?? 'auto')

      if (parsed.isRunning && parsed.targetTime) {
        const remaining = Math.max(0, Math.ceil((parsed.targetTime - Date.now()) / 1000))
        setTargetTime(parsed.targetTime)
        setIsRunning(remaining > 0)
        setTimeLeft(remaining)
      } else {
        setIsRunning(false)
        setTargetTime(null)
        setTimeLeft(Math.max(0, parsed.timeLeft))
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY)
    } finally {
      setHasHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    const stateToPersist: PersistedState = {
      mode,
      durations,
      timeLeft,
      completedFocusSessions,
      isRunning,
      targetTime,
      soundEnabled,
      theme,
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToPersist))
  }, [mode, durations, timeLeft, completedFocusSessions, isRunning, targetTime, soundEnabled, theme, hasHydrated])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = () => {
      setSystemTheme(mediaQuery.matches ? 'dark' : 'light')
    }

    updateSystemTheme()
    mediaQuery.addEventListener('change', updateSystemTheme)
    return () => mediaQuery.removeEventListener('change', updateSystemTheme)
  }, [])

  const effectiveTheme = theme === 'auto' ? systemTheme : theme

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', effectiveTheme)
  }, [effectiveTheme])

  useEffect(() => {
    if (!isRunning || targetTime === null) {
      return
    }

    const intervalId = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000))
      setTimeLeft(remaining)
    }, 250)

    return () => window.clearInterval(intervalId)
  }, [isRunning, targetTime])

  useEffect(() => {
    if (timeLeft !== 0 || isSessionAdvancing) {
      return
    }

    setIsSessionAdvancing(true)
    setIsRunning(false)
    setTargetTime(null)
    playCompletionSound(soundEnabled, mode === 'focus' ? 'focus' : 'break')

    let nextMode: TimerMode = 'focus'
    if (mode === 'focus') {
      const nextValue = completedFocusSessions + 1
      nextMode = nextValue % LONG_BREAK_EVERY === 0 ? 'longBreak' : 'shortBreak'
      setCompletedFocusSessions(nextValue)
    }
    setMode(nextMode)
    setTimeLeft(durations[nextMode] * 60)

    const title = mode === 'focus' ? 'Session complete' : "Break's over"
    const subline =
      nextMode === 'focus' ? 'Time to focus' : `Take a ${durations[nextMode]} min break`
    setCompletion({ title, subline, nextLabel: `Start ${modeLabels[nextMode]}` })
    setRingBurst(true)
    showCompletionNotification(title, subline)

    window.setTimeout(() => setIsSessionAdvancing(false), 0)
  }, [timeLeft, mode, soundEnabled, durations, isSessionAdvancing, completedFocusSessions])

  useEffect(() => {
    document.title = `${formatTime(timeLeft)} • ${modeLabels[mode]}`
    return () => {
      document.title = 'Deep Work Timer'
    }
  }, [timeLeft, mode])

  const progress = useMemo(() => {
    const elapsed = modeDurationSeconds - timeLeft
    return Math.min(100, Math.max(0, (elapsed / modeDurationSeconds) * 100))
  }, [modeDurationSeconds, timeLeft])

  const handleSelectMode = useCallback(
    (newMode: TimerMode) => {
      setMode(newMode)
      setIsRunning(false)
      setTargetTime(null)
      setTimeLeft(durations[newMode] * 60)
    },
    [durations],
  )

  const handleDurationChange = (targetMode: TimerMode, nextValue: number) => {
    if (Number.isNaN(nextValue)) {
      return
    }

    const clamped = Math.min(120, Math.max(1, nextValue))
    setDurations((current) => ({ ...current, [targetMode]: clamped }))

    if (targetMode === mode && !isRunning) {
      setTimeLeft(clamped * 60)
    }
  }

  const handleReset = useCallback(() => {
    setIsRunning(false)
    setTargetTime(null)
    setTimeLeft(durations[mode] * 60)
  }, [durations, mode])

  const handleToggleTimer = useCallback(() => {
    if (isRunning) {
      setIsRunning(false)
      setTargetTime(null)
      return
    }

    if (!audioUnlockedRef.current) {
      unlockAudio()
      audioUnlockedRef.current = true
    }

    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined)
      }
    } catch {
      // Notifications are optional.
    }

    const nextTarget = Date.now() + timeLeft * 1000
    setTargetTime(nextTarget)
    setIsRunning(true)
  }, [isRunning, timeLeft])

  const handleDismissCompletion = useCallback(() => setCompletion(null), [])

  const handleStartNext = useCallback(() => {
    setCompletion(null)
    handleToggleTimer()
  }, [handleToggleTimer])

  const isOverlayOpen = completion !== null

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isOverlayOpen || isEditableElement(event.target)) {
        return
      }

      if (event.code === 'Space') {
        event.preventDefault()
        handleToggleTimer()
      }

      if (event.key.toLowerCase() === 'r') {
        handleReset()
      }

      if (event.key === '1') {
        handleSelectMode('focus')
      }

      if (event.key === '2') {
        handleSelectMode('shortBreak')
      }

      if (event.key === '3') {
        handleSelectMode('longBreak')
      }

      if (event.key.toLowerCase() === 'm') {
        setSoundEnabled((current) => !current)
      }

      if (event.key.toLowerCase() === 't') {
        setTheme((current) => cycleThemePreference(current))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleToggleTimer, handleReset, handleSelectMode, isOverlayOpen])

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPromptEvent(event as BeforeInstallPromptEvent)
    }

    const onInstalled = () => {
      setInstallPromptEvent(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const handleInstallApp = async () => {
    if (!installPromptEvent) {
      return
    }

    await installPromptEvent.prompt()
    await installPromptEvent.userChoice
    setInstallPromptEvent(null)
  }

  return (
    <main className="app-shell">
      <section className="panel">
        <p className="eyebrow">Deep Focus System</p>
        <h1>Deep Work Timer</h1>
        <p className="subtitle">Single-purpose focus sessions. Zero clutter. Maximum output.</p>

        <div className="mode-switcher">
          {(Object.keys(modeLabels) as TimerMode[]).map((timerMode) => (
            <button
              key={timerMode}
              className={`mode-btn ${mode === timerMode ? 'active' : ''}`}
              onClick={() => handleSelectMode(timerMode)}
              type="button"
            >
              {modeLabels[timerMode]}
            </button>
          ))}
        </div>

        <div
          className={`timer-ring ${ringBurst ? 'completed' : ''}`}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) {
              setRingBurst(false)
            }
          }}
          style={{ ['--progress' as string]: `${progress}%` }}>
          <div className="timer-content">
            <p className="timer-mode">{modeLabels[mode]}</p>
            <p className="timer-time">{formatTime(timeLeft)}</p>
          </div>
        </div>

        <div className="controls">
          <button className="primary" onClick={handleToggleTimer} type="button">
            {isRunning ? 'Pause' : 'Start'}
          </button>
          <button className="ghost" onClick={handleReset} type="button">
            Reset
          </button>
        </div>

        <div className="metrics">
          <article>
            <span>Completed Focus Sessions</span>
            <strong>{completedFocusSessions}</strong>
          </article>
          <article>
            <span>Next Long Break In</span>
            <strong>{LONG_BREAK_EVERY - (completedFocusSessions % LONG_BREAK_EVERY)}</strong>
          </article>
        </div>
      </section>

      <section className="settings">
        <h2>Session Lengths</h2>
        <p>Fine-tune your rhythm in minutes.</p>

        <div className="inputs">
          {(Object.keys(modeLabels) as TimerMode[]).map((timerMode) => (
            <label key={timerMode}>
              <span>{modeLabels[timerMode]}</span>
              <input
                value={durations[timerMode]}
                type="number"
                min={1}
                max={120}
                onChange={(event) => handleDurationChange(timerMode, Number(event.target.value))}
              />
            </label>
          ))}
        </div>

        <div className="preferences">
          <div className="theme-group">
            <span>Theme</span>
            <div className="theme-options" role="radiogroup" aria-label="Theme mode">
              {(['light', 'dark', 'auto'] as ThemeMode[]).map((themeMode) => (
                <button
                  key={themeMode}
                  type="button"
                  className={`theme-btn ${theme === themeMode ? 'active' : ''}`}
                  onClick={() => setTheme(themeMode)}
                >
                  {themeMode === 'auto'
                    ? `Auto (${systemTheme === 'dark' ? 'Dark' : 'Light'})`
                    : themeMode[0].toUpperCase() + themeMode.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <label className="toggle">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(event) => setSoundEnabled(event.target.checked)}
            />
            <span>Sound notifications</span>
          </label>

          {installPromptEvent && (
            <button className="ghost install-btn" type="button" onClick={() => void handleInstallApp()}>
              Install app on this device
            </button>
          )}
        </div>

        <div className="shortcuts">
          <h3>Shortcuts</h3>
          <ul>
            <li>
              <kbd>Space</kbd> Start / Pause
            </li>
            <li>
              <kbd>R</kbd> Reset timer
            </li>
            <li>
              <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> Switch modes
            </li>
            <li>
              <kbd>M</kbd> Toggle sound
            </li>
            <li>
              <kbd>T</kbd> Cycle theme (Light / Dark / Auto)
            </li>
          </ul>
        </div>
      </section>
      {completion && (
        <CompletionOverlay
          info={completion}
          onStartNext={handleStartNext}
          onDismiss={handleDismissCompletion}
        />
      )}
    </main>
  )
}

export default App
