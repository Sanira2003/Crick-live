"use client";

import toast from "react-hot-toast";

type ConfirmToastOptions = {
  message: string;
  confirmText?: string;
  cancelText?: string;
};

export function confirmWithToast({
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
}: ConfirmToastOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (value: boolean, id: string) => {
      toast.dismiss(id);
      resolve(value);
    };

    toast.custom(
      (t) => (
        <div className="w-[min(90vw,360px)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
          <p className="text-sm text-slate-800">{message}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button className="btn btn-secondary" onClick={() => close(false, t.id)}>
              {cancelText}
            </button>
            <button className="btn btn-danger" onClick={() => close(true, t.id)}>
              {confirmText}
            </button>
          </div>
        </div>
      ),
      { duration: Infinity },
    );
  });
}

