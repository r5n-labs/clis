import { Exit, select } from "@r5n/cli-core";
import type { ReviewCatalogue } from "../../reports/ReviewCatalogue";

export class ReviewPrompts {
  constructor(private readonly catalogue: ReviewCatalogue) {}

  async candidate(): Promise<string> {
    const items = this.catalogue.candidates();
    if (!items.length)
      throw new Exit("No review candidates in this snapshot", "Run 'argus report create' to refresh it");
    return select({
      message: "Review candidate",
      options: items.map((item) => ({
        value: item.reviewId,
        label: `${item.path}:${item.line} · ${item.target} · ${item.question}`,
        hint: item.evaluation?.answer.choice ?? item.status,
      })),
    });
  }
}
