import { useEffect } from 'react';
/** Shared modal lifecycle: Escape, focus trap/restoration, and route-change dismissal. */
export function useDialog(open: boolean, close: () => void, dismissOnRoute = true) {
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
    const dialog = dialogs.at(-1);
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
    focusable()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (Array.from(document.querySelectorAll('[role="dialog"]')).at(-1) !== dialog) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const items = focusable(); const first = items[0], last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', keydown);
    if (dismissOnRoute) window.addEventListener('hashchange', close);
    if (dismissOnRoute) window.addEventListener('popstate', close);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('hashchange', close); window.removeEventListener('popstate', close); previous?.isConnected && previous.focus(); };
  }, [open]);
}
