# @r5n/argus-linux-arm64

The Linux arm64 binaries of Argus: `bin/argus`, linked against glibc, and `bin/argus-static`, linked statically against musl. Install [`@r5n/argus`](https://www.npmjs.com/package/@r5n/argus), which depends on this package on Linux arm64. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

`THIRD_PARTY_NOTICES.md` holds the licences of the parsers that the binary compiles in, `BLOOD_NOTICES.md` those of the Blood library and musl.
