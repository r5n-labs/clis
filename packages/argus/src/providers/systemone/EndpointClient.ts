import { Exit } from "@r5n/cli-core";
import { type ReviewModel, resolveModel } from "../models";
import { type ClientOptions, SystemOneClient, type Transport } from "./SystemOneClient";

const WHITESPACE = /\s/;

export class EndpointClient extends SystemOneClient {
  constructor(
    model: ReviewModel,
    key: string,
    endpoint: string,
    transport: Transport = fetch,
    options: ClientOptions = {},
  ) {
    if (!key || WHITESPACE.test(key)) throw new Exit(`Set ${model.keyVariable} to a valid API key`);
    super(
      {
        name: model.endpointName,
        key,
        credentials: model.keyVariable,
        endpoint: (payload) => {
          if (resolveModel(payload.model).urlVariable !== model.urlVariable)
            throw new Exit(`Expected a ${model.endpointName} model`);
          return endpoint;
        },
        unwrap: (value) => value,
      },
      transport,
      options,
    );
  }
}
