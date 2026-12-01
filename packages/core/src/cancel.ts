export class Cancel extends Error {
  readonly _tag = "Cancel";

  constructor(message = "Operation cancelled") {
    super(message);
  }
}
