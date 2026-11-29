import type { InputHTMLAttributes, ReactNode } from 'react';
import styles from './TextField.module.css';

interface Props extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'id'
> {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  /** Shown at the right inside the field (the card brand). */
  adornment?: ReactNode;
}

/** A labelled input that announces its error and keeps the label visible while typing. */
export default function TextField({
  id,
  label,
  value,
  onChange,
  error,
  adornment,
  ...input
}: Props) {
  const errorId = `${id}-error`;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <input
          {...input}
          id={id}
          className={`${styles.input} ${error ? styles.invalid : ''}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {adornment && <span className={styles.adornment}>{adornment}</span>}
      </div>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
