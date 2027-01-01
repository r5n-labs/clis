# @r5n/ariadne-linux-arm64

The Linux arm64 binaries of Ariadne: `bin/ariadne`, linked against glibc, and `bin/ariadne-static`, linked statically against musl. Install [`@r5n/ariadne`](https://www.npmjs.com/package/@r5n/ariadne), which depends on this package on Linux arm64. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

`BLOOD_NOTICES.md` holds the licences of the Blood library that the binary compiles in and of musl.
