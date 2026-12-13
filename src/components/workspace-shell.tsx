import type { ReactNode } from "react";
import Link from "next/link";

export default function WorkspaceShell({ library }: { library: ReactNode }) {
  return <>
    <a className="skip-link" href="#main-content">Skip to library</a>
    <header className="topbar"><div className="frame topbar-inner">
      <Link className="brand" href="/" aria-label="Document AI home"><span className="mark" aria-hidden="true">D<span>•</span></span>Document <span className="brand-light">AI</span></Link>
      <nav aria-label="Main navigation"><a href="#main-content" aria-current="page">Library</a></nav>
      <span className="workspace-label"><span aria-hidden="true" />Local workspace</span>
    </div></header>
    <main className="frame" id="main-content">
      <section className="hero" aria-labelledby="page-title">
        <div><p className="eyebrow">A LITTLE ORDER. A CLEARER MIND.</p><h1 id="page-title">Your documents,<br /><em>all in one place.</em></h1><p className="hero-description">Keep the PDFs that matter close at hand.<br />Upload, organize, and return to the original whenever you need it.</p></div>
        <div className="paper-art" aria-hidden="true"><div className="paper rear"><span /><span /><span /></div><div className="paper front"><span className="paper-label">A PLACE FOR<br />WHAT MATTERS.</span><div className="paper-line" /><div className="paper-line short" /><span className="paper-stamp">PDF</span></div><span className="art-spark">✳</span></div>
      </section>
      {library}
      <aside className="workspace-note"><span aria-hidden="true">◈</span><p><strong>Made for this browser.</strong> Your library uses a private workspace cookie. Keep the cookie to revisit your saved PDFs; another browser or private window has its own library.</p></aside>
    </main>
    <footer className="frame footer"><Link className="footer-brand" href="/">Document AI</Link><span>Keep your originals. Find your focus.</span><span>Local PDF library</span></footer>
  </>;
}
