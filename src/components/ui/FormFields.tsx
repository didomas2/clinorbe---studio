import React, { useId } from 'react';

interface BaseFieldProps {
  id?: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
}

interface InputFieldProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {}

export function InputField({
  id,
  label,
  error,
  hint,
  required,
  className = '',
  ...props
}: InputFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-xs font-semibold text-[#172B3A]">
        {label}
        {required && (
          <span className="text-red-600 ml-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        id={fieldId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={`h-10 w-full rounded-lg border bg-white px-3 text-sm text-[#172B3A] placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 ${
          error
            ? 'border-red-500 focus:border-red-600'
            : 'border-slate-300 focus:border-[#24677D]'
        } disabled:bg-slate-100 disabled:text-slate-500 ${className}`}
        {...props}
      />
      {error && (
        <p id={`${fieldId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${fieldId}-hint`} className="text-xs text-[#64748B]">
          {hint}
        </p>
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectFieldProps
  extends BaseFieldProps,
    Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  options?: readonly SelectOption[];
}

export function SelectField({
  id,
  label,
  error,
  hint,
  required,
  className = '',
  options,
  children,
  ...props
}: SelectFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-xs font-semibold text-[#172B3A]">
        {label}
        {required && (
          <span className="text-red-600 ml-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <select
        id={fieldId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={`h-10 w-full rounded-lg border bg-white px-3 text-sm text-[#172B3A] transition-colors focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 ${
          error
            ? 'border-red-500 focus:border-red-600'
            : 'border-slate-300 focus:border-[#24677D]'
        } disabled:bg-slate-100 disabled:text-slate-500 ${className}`}
        {...props}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      {error && (
        <p id={`${fieldId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${fieldId}-hint`} className="text-xs text-[#64748B]">
          {hint}
        </p>
      )}
    </div>
  );
}

interface TextareaFieldProps
  extends BaseFieldProps,
    Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {}

export function TextareaField({
  id,
  label,
  error,
  hint,
  required,
  className = '',
  rows = 3,
  ...props
}: TextareaFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-xs font-semibold text-[#172B3A]">
        {label}
        {required && (
          <span className="text-red-600 ml-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#172B3A] placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 ${
          error
            ? 'border-red-500 focus:border-red-600'
            : 'border-slate-300 focus:border-[#24677D]'
        } disabled:bg-slate-100 disabled:text-slate-500 ${className}`}
        {...props}
      />
      {error && (
        <p id={`${fieldId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${fieldId}-hint`} className="text-xs text-[#64748B]">
          {hint}
        </p>
      )}
    </div>
  );
}
