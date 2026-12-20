import { processTmdbReview } from "@/lib/tmdb-review-content";

describe("processTmdbReview", () => {
  it("renders TMDB emphasis tags and keeps paragraph breaks", () => {
    const { html, text } = processTmdbReview(
      "<em>'Alien: Romulus'</em> is actually very good.\n\nCailee Spaeny was excellent."
    );

    expect(html).toContain("<em>'Alien: Romulus'</em>");
    expect(html).toContain("<p>");
    expect(html).not.toContain("<em>'Alien: Romulus'</em> is actually very good.\n");
    expect(text).toContain("'Alien: Romulus' is actually very good.");
    expect(text).not.toContain("<em>");
  });

  it("strips unsafe markup and keeps the readable text", () => {
    const { html, text } = processTmdbReview(
      'Nice film.<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">link</a>'
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(text).toContain("Nice film.");
  });

  it("escapes plain text and turns markdown emphasis into italics", () => {
    const { html } = processTmdbReview("Score < 5 and *Alien*.");

    expect(html).toContain("Score &lt; 5");
    expect(html).toContain("<em>Alien</em>");
  });
});
