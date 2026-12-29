import { useEffect, useRef } from 'react';

export default function Toast({ message, onDone, raised = false }) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const timer = setTimeout(() => doneRef.current(), 2600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={`toast ${raised ? 'raised' : ''}`} role="status" aria-live="polite">
      {message}
    </div>
  );
}
