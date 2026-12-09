import { ThemeProvider as NextThemesProvider } from "next-themes"
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ACCENT_OPTIONS, isAccentName, type AccentName, type ThemeName } from "./themes"

const ACCENT_STORAGE_KEY = "financetrack-accent"

interface ThemeProviderProps {
    children: ReactNode
    defaultTheme?: ThemeName
    storageKey?: string
    enableSystem?: boolean
    disableTransitionOnChange?: boolean
}

interface AccentContextValue {
    accent: AccentName
    setAccent: (accent: AccentName) => void
}

const AccentContext = createContext<AccentContextValue | null>(null)

function readStoredAccent(): AccentName {
    try {
        const stored = window.localStorage.getItem(ACCENT_STORAGE_KEY)
        return isAccentName(stored) ? stored : "default"
    } catch {
        return "default"
    }
}

function syncThemeColorMeta() {
    const bg = window.getComputedStyle(document.documentElement).backgroundColor
    if (!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent") return

    const metas = Array.from(
        document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
    )
    if (metas.length === 0) {
        const meta = document.createElement("meta")
        meta.name = "theme-color"
        meta.content = bg
        document.head.appendChild(meta)
        return
    }
    const [primaryMeta, ...extraMetas] = metas
    primaryMeta.removeAttribute("media")
    primaryMeta.content = bg
    for (const extra of extraMetas) {
        extra.remove()
    }
}

export function ThemeProvider({
    children,
    defaultTheme = "system",
    storageKey = "financetrack-theme",
    enableSystem = true,
    disableTransitionOnChange = true,
}: ThemeProviderProps) {
    // Read synchronously so the accent class is correct on first render (matches the
    // blocking script in index.html, avoiding a flash of the default accent).
    const [accent, setAccent] = useState<AccentName>(readStoredAccent)
    const isInitialMountRef = useRef(true)

    useEffect(() => {
        // Class names follow the "theme-<accent>" convention in index.css.
        const root = document.documentElement
        const isSwitching = !isInitialMountRef.current
        isInitialMountRef.current = false
        let rafId: number | null = null

        if (isSwitching) {
            root.classList.add("theme-switching")
        }

        for (const { value } of ACCENT_OPTIONS) {
            if (value !== "default") {
                root.classList.toggle(`theme-${value}`, accent === value)
            }
        }

        if (isSwitching) {
            // Flush styles synchronously before re-enabling transitions.
            void window.getComputedStyle(root).color
            rafId = window.requestAnimationFrame(() => {
                root.classList.remove("theme-switching")
            })
        }

        try {
            window.localStorage.setItem(ACCENT_STORAGE_KEY, accent)
        } catch {
            // Persistence is best-effort (private mode, quota errors, etc.)
        }

        return () => {
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId)
            }
            root.classList.remove("theme-switching")
        }
    }, [accent])

    // Sync accent across tabs even when signed out, and reset on explicit sign-out
    // so one user's account accent cannot bleed into the next user on a shared browser.
    useEffect(() => {
        const handleStorage = (event: StorageEvent) => {
            if (event.key !== ACCENT_STORAGE_KEY) return
            if (event.newValue === null) {
                setAccent("default")
                return
            }
            if (isAccentName(event.newValue)) {
                setAccent(event.newValue)
            }
        }
        const handleSignedOut = () => {
            try {
                window.localStorage.removeItem(ACCENT_STORAGE_KEY)
            } catch {
                // Storage unavailable.
            }
            setAccent("default")
        }
        window.addEventListener("storage", handleStorage)
        window.addEventListener("app:signed-out", handleSignedOut)
        return () => {
            window.removeEventListener("storage", handleStorage)
            window.removeEventListener("app:signed-out", handleSignedOut)
        }
    }, [])

    // Keep `<meta name="theme-color">` synced whenever `<html>` theme/accent classes change.
    useEffect(() => {
        syncThemeColorMeta()
        const observer = new MutationObserver(() => {
            syncThemeColorMeta()
        })
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class"],
        })
        return () => observer.disconnect()
    }, [])

    const accentValue = useMemo(() => ({ accent, setAccent }), [accent])

    return (
        <NextThemesProvider
            attribute="class"
            themes={["light", "dark"]}
            defaultTheme={defaultTheme}
            storageKey={storageKey}
            enableSystem={enableSystem}
            disableTransitionOnChange={disableTransitionOnChange}
        >
            <AccentContext.Provider value={accentValue}>
                {children}
            </AccentContext.Provider>
        </NextThemesProvider>
    )
}

// eslint-disable-next-line react-refresh/only-export-components -- hook export alongside provider is intentional
export function useAccent(): AccentContextValue {
    const context = useContext(AccentContext)
    if (!context) {
        throw new Error("useAccent must be used within a ThemeProvider.")
    }
    return context
}
