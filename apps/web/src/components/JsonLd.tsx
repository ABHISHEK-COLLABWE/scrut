/**
 * Renders a JSON-LD graph. Kept as a component so pages read as one node per
 * entity instead of hand-rolled script strings; `<` is escaped so the payload
 * can never close the script element early.
 */
export default function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
