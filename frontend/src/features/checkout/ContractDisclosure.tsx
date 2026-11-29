import { useEffect, useId, useState } from 'react';
import { contractUrl, loadContractPdf } from './contractPdf';
import styles from './ContractDisclosure.module.css';

function PdfPreview({ title, url }: { title: string; url: string }) {
  const [preview, setPreview] = useState<string | null | undefined>();
  const [copyMessage, setCopyMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let active = true;
    let objectUrl: string | undefined;
    void loadContractPdf(url, controller.signal)
      .then((pdf) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(pdf);
        setPreview(objectUrl);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyMessage('Link copied.');
    } catch {
      setCopyMessage('Select and copy the link above.');
    }
  };

  return (
    <>
      {preview === undefined && <p role="status">Loading the official PDF…</p>}
      {preview === null && (
        <>
          <p role="status">
            We couldn’t show the PDF here. Open it or copy the official link to
            read it.
          </p>
          {/* The document host does not allow reading it from this page (no CORS): never a dead end. */}
          <a
            className={styles.open}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the PDF
          </a>
        </>
      )}
      {preview && (
        <iframe
          title={`${title} PDF`}
          src={preview}
          className={styles.preview}
        />
      )}
      <label className={styles.link}>
        Official document link
        <input
          value={url}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <button type="button" className={styles.button} onClick={copyLink}>
        Copy link
      </button>
      <p role="status" className={styles.copyMessage}>
        {copyMessage}
      </p>
    </>
  );
}

export default function ContractDisclosure({
  title,
  permalink,
}: {
  title: string;
  permalink: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const url = contractUrl(permalink);

  return (
    <div className={styles.disclosure}>
      <button
        type="button"
        className={styles.button}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((open) => !open)}
      >
        {expanded ? 'Hide' : 'Read'} {title.toLowerCase()}
      </button>
      <section
        id={panelId}
        aria-label={title}
        hidden={!expanded}
        className={styles.panel}
      >
        {expanded &&
          (url ? (
            <PdfPreview key={url} title={title} url={url} />
          ) : (
            <p role="alert">The official document link is unavailable.</p>
          ))}
      </section>
    </div>
  );
}
