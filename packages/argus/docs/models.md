# Models

[Argus](../README.md) / Models

Argus uses models to answer structured choice questions about supplied code and evidence. Choose the model with the existing `model` setting; the provider is selected automatically.

| Model | `model` value | Service | Environment variables |
| --- | --- | --- | --- |
| Jev (default) | `jev-1.13.0` | TypeSafe | `TYPESAFE_API_KEY`; optionally `TYPESAFE_API_URL` ([custom endpoint](#custom-typesafe-endpoint)) |
| Clef | `clef` or `@cf/cloudflare/clef` | Cloudflare Workers AI, or a [self-hosted endpoint](#self-hosted-clef-endpoint) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`; or `CLEF_API_URL` with `CLEF_API_KEY` |
| Clef Flash | `clef-flash` or `@cf/cloudflare/clef-flash` | Cloudflare Workers AI, or a [self-hosted endpoint](#self-hosted-clef-endpoint) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`; or `CLEF_FLASH_API_URL` with `CLEF_FLASH_API_KEY` |

Clef and Clef Flash provide the structured choice interface used by Argus. This integration sends text code context; it does not submit images. See the official [Clef](https://developers.cloudflare.com/workers-ai/models/clef/) and [Clef Flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/) model pages.

## Choose a model

From the monorepo root:

```sh
argus config set model clef --config /path/to/reviews/config.json
argus run --dry-run --config /path/to/reviews/config.json
argus run --limit 5 --config /path/to/reviews/config.json
```

For Clef Flash, use `clef-flash`. For Jev, use `jev-1.13.0`. Other unprefixed model IDs are passed to TypeSafe, so their availability depends on that API; unsupported Cloudflare model IDs are rejected during planning.

The short and canonical Cloudflare names share a cache identity. Different models and providers keep separate answers, and so do different [custom TypeSafe endpoints](#custom-typesafe-endpoint) and [self-hosted Clef endpoints](#self-hosted-clef-endpoint). Existing Jev and Clef configurations and cached answers remain usable.

## Credentials

Provide credentials through the process environment. For Cloudflare, use your account ID and a token permitted to run Workers AI models; [Cloudflare's REST API setup guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) describes how to obtain them. `CLOUDFLARE_AUTH_TOKEN` is also accepted when `CLOUDFLARE_API_TOKEN` is unset, empty or only whitespace.

For Jev, supply `TYPESAFE_API_KEY`. [TypeSafe's documentation](https://docs.typesafe.ai/primitives) describes its question API.

For a [self-hosted Clef endpoint](#self-hosted-clef-endpoint), supply the key of that model's own pair: `CLEF_API_KEY` for `clef`, `CLEF_FLASH_API_KEY` for `clef-flash`. The Cloudflare variables are then not needed for that model.

Credentials do not belong in Argus configuration and are never persisted in its cache or reports. [Atlas](../../atlas/README.md) can supply them through environment composition. `run --dry-run`, configuration editing and report commands do not need API credentials or make model requests.

`TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL` follow the same rule: they are read from the process environment only and are never configuration fields. They decide where your source code is sent, so they are treated like credentials.

## Custom TypeSafe endpoint

By default every TypeSafe model, including Jev, sends its requests to `https://api.typesafe.ai/v1/systemone`. To send them to a gateway or self-hosted service instead, set `TYPESAFE_API_URL` next to `TYPESAFE_API_KEY`:

```sh
export TYPESAFE_API_KEY=...
export TYPESAFE_API_URL=https://llm.example.com/v1/systemone
argus run --dry-run --config /path/to/reviews/config.json
argus run --limit 5 --config /path/to/reviews/config.json
```

The URL must speak the same System One protocol as TypeSafe: it receives a JSON `POST` with `Authorization: Bearer <TYPESAFE_API_KEY>`, the model name, the selected source context and the questions, and must answer with the same JSON shape. Argus validates every response with the same rules as for the default endpoint and rejects anything that does not match; a custom URL does not loosen validation.

Selected source code is sent to that URL in the request body, and your API key goes with it. Point `TYPESAFE_API_URL` only at services you trust with both. Clef models ignore the variable.

## Self-hosted Clef endpoint

By default Clef and Clef Flash run on Cloudflare Workers AI. To send one of them to a self-hosted System One service instead, set that model's URL variable and its key. Each model has its own pair:

| Model | URL variable | Key variable |
| --- | --- | --- |
| `clef` or `@cf/cloudflare/clef` | `CLEF_API_URL` | `CLEF_API_KEY` |
| `clef-flash` or `@cf/cloudflare/clef-flash` | `CLEF_FLASH_API_URL` | `CLEF_FLASH_API_KEY` |

```sh
export CLEF_API_URL=https://clef.example/v1/systemone
export CLEF_API_KEY=...
argus config set model clef --config /path/to/reviews/config.json
argus run --dry-run --config /path/to/reviews/config.json
argus run --limit 5 --config /path/to/reviews/config.json
```

The service receives a JSON `POST` with `Authorization: Bearer <key>`, the request model `clef` or `clef-flash`, the selected source context and the questions. It must answer with the System One body that TypeSafe returns, `{ "model", "answers", "usage" }`, without the Cloudflare envelope `{ "success", "result" }`; an enveloped body is rejected as an invalid response. Every response goes through the same validator as Cloudflare's, and the Clef request limits (64 questions, 255 answer choices, 13 MiB) stay the same whichever endpoint answers.

Each model reads only its own pair, so one host never receives the other host's key. With only `CLEF_API_URL` set, `clef-flash` still goes to Cloudflare Workers AI. TypeSafe models ignore the Clef variables, and Clef models ignore `TYPESAFE_API_URL`.

When a URL variable is set, its key variable is required: `run` trims surrounding whitespace from the key, as it does for the other providers, and stops with exit code 1 before any request when the trimmed key is empty or still has whitespace inside it; the message names the key variable. `run --dry-run` plans offline and needs no key. An HTTP 401 or 403 from the endpoint fails with a hint to check the key variable. Unset the URL variable to send the model back to Cloudflare Workers AI.

While a URL variable is set, the progress line of `run` and the `model` of the report name the model and the variable instead of the Cloudflare model ID, for example `clef-flash (CLEF_FLASH_API_URL)`, so you can see where the requests go without the URL being printed. The cache identity is unchanged by that label.

Selected source code is sent to that URL in the request body, and the key goes with it. Point the URL variables only at services you trust with both.

## Endpoint URLs

`TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL` share the rules below. They are environment-only because `.argus/config.json` normally lives inside the reviewed project. If a URL could be configured there, a hostile repository could redirect your key and source code to a server it controls. Setting it in your shell, in CI secrets or through [Atlas](../../atlas/README.md) keeps the decision with you.

An invalid value stops the command with exit code 1 (error tag `InvalidApiUrl`) before any request is made. The message names the variable that was read and never repeats the value. The accepted forms are:

| Rule | Detail |
| --- | --- |
| Absolute URL | A relative path or a bare host name is rejected. Surrounding whitespace is trimmed; whitespace or control characters inside the value are rejected. |
| `https:` | The only scheme accepted for remote hosts. |
| `http:` for loopback only | Allowed for `localhost`, `127.0.0.0/8` and `::1`, for local gateways and tests. Any other `http:` host, a private network address included, is rejected. |
| No username or password | `https://user:secret@host/` is rejected. The key belongs in the model's key variable. |
| No query string | `https://host/path?token=...` is rejected, even when empty, so that nothing secret can ride in a URL that tools might log. |
| No fragment | `https://host/path#...` is rejected. |
| Empty or whitespace | Treated as unset. For `TYPESAFE_API_URL` only, a value equal to the default endpoint also behaves as unset. |

Redirects are never followed, so an endpoint cannot forward your key and source to another host; a redirect fails the request.

Every command that plans a review (`run`, `run --dry-run`, `report create` and `report verify`) reads the URL variable of the configured model, so the cache lookup matches what `run` would send. Planning needs no API key and makes no request, so `run --dry-run` works offline with a custom URL. Report retrieval and configuration commands do not read it.

Answers and request receipts obtained through a custom URL are cached under their own identity: the normalised URL joins the question and request fingerprints. They are never mixed with answers from the default TypeSafe endpoint or from Cloudflare Workers AI, and two different URLs do not share answers. When the variable is unset, identities are exactly what they were before, so existing caches remain valid. Switching the URL schedules the affected checks again, and `run --dry-run` shows how many. The API key is not part of the identity.

## Requests and limits

Argus applies the smaller of its configured request budget and the provider's limits. Defaults remain 32 questions and 100,000 bytes per request. Cloudflare batches are capped at 64 questions and 13 MiB, with at most 255 answer choices per question. Invalid choices or unsupported Cloudflare models fail before API calls; oversized checks are reported as blocked.

Argus sends its selected context intact, but byte limits are not token limits. Cloudflare documents that state exceeding the model's context window may be truncated. A complete client payload therefore does not guarantee that the model considered every part of it; see the [Clef input specification](https://developers.cloudflare.com/workers-ai/models/clef/).

Retries and expanded-context follow-ups can make additional requests. Use `--limit`, `--follow-up-limit` and `--retries` to bound a trial; see [running and caching](execution.md). Reported confidence is not a calibrated guarantee of correctness.

## Compare and extend

The [judgement benchmark](benchmark.md) accepts the same model names. It helps compare answers on a small synthetic fixture set; it does not establish which model is best for every project.

Model selection and network adapters are separate from source extraction, review planning, caching and reports. Additional providers can implement the shared evaluation contract without changing language adapters. See [the architecture](../ARCHITECTURE.md) for ownership and extension points.
