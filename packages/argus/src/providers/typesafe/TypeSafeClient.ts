import { API_ENDPOINT, DEFAULT_MODEL } from "../../constants";
import { resolveEndpoint } from "../endpoint";
import { resolveModel } from "../models";
import { EndpointClient } from "../systemone/EndpointClient";
import type { ClientOptions, Transport } from "../systemone/SystemOneClient";

export class TypeSafeClient extends EndpointClient {
  constructor(key: string, transport: Transport = fetch, options: ClientOptions = {}, endpoint?: string) {
    const model = resolveModel(DEFAULT_MODEL);
    const target = resolveEndpoint(model.urlVariable, endpoint, API_ENDPOINT) ?? API_ENDPOINT;
    super(model, key, target, transport, options);
  }
}
