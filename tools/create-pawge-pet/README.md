# create-pawge-pet

> Scaffold a new Pawge pet that passes every conformance suite out of the box.

Generates a new pet based on the grey box: a character spec and personality, a grey-box body and render pipeline, `kit-motion` movement, a `kit-brain` mind, one example skill, English and Chinese dictionaries, the `@pawge/testkit` conformance suites and a Pet Studio setup.

## Usage

```sh
pnpm create pawge-pet my-pet [--id my-pet] [--name "My Pet"]
cd my-pet
pnpm install
pnpm test     # conformance suites
pnpm studio   # open Pet Studio with your pet
```

From there, replace the grey box one layer at a time.

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/next/apps/site/src/content/en/create.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
