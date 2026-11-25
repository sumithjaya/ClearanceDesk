"use client";

export function PrintButton() {
  return <button type="button" className="button" onClick={() => window.print()}>Print or Save PDF</button>;
}
