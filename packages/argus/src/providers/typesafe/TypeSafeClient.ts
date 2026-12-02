import { Exit } from "@r5n/cli-core";
import { API_ENDPOINT } from "../../constants";
import { resolveModel } from "../models";
import { type ClientOptions, SystemOneClient, type Transport } from "../systemone/SystemOneClient";
import { resolveEndpoint } from "./endpoint";

export class TypeSafeClient extends SystemOneClient {
  constructor(key: string, transport: Transport = fetch, options: ClientOptions = {}, endpoint?: string) {
    if (!key || /\s/.test(key)) throw new Exit("Set TYPESAFE_API_KEY to a valid API key");
    const target = resolveEndpoint(endpoint) ?? API_ENDPOINT;
    super(
      {
        name: "TypeSafe",
        key,
        credentials: "TYPESAFE_API_KEY",
        endpoint: (payload) => {
          if (resolveModel(payload.model).provider !== "typesafe") throw new Exit("Expected a TypeSafe model");
          return target;
        },
        unwrap: (value) => value,
      },
      transport,
      options,
    );
  }
}
