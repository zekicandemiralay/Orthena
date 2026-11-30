import { create } from 'zustand';

// Transient UI state: toasts, the confirm dialog, the open appointment sheet.

let toastId = 0;

const useUi = create((set, get) => ({
  toasts: [],
  confirm: null, // { title, message, confirmLabel, danger, input?, resolve }
  appointmentId: null, // the appointment shown in the detail sheet
  editor: null, // { appointment?, defaults? } for the appointment editor (provider)

  toast(message, { kind = 'info', duration = 4000, action } = {}) {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, message, kind, action }] });
    if (duration) setTimeout(() => get().dismiss(id), duration);
    return id;
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  /** Promise-based confirm (never window.confirm: some web views block it). Resolves true/false, or the typed text with `input`. */
  ask(opts) {
    return new Promise((resolve) => set({ confirm: { ...opts, resolve } }));
  },
  answer(value) {
    const c = get().confirm;
    set({ confirm: null });
    c?.resolve(value);
  },

  openAppointment: (id) => set({ appointmentId: id }),
  closeAppointment: () => set({ appointmentId: null }),
  openEditor: (opts = {}) => set({ editor: opts }),
  closeEditor: () => set({ editor: null }),
}));

export const toast = (...a) => useUi.getState().toast(...a);
export const ask = (opts) => useUi.getState().ask(opts);

export default useUi;
