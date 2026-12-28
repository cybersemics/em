# em

**em** is a beautiful, minimalistic note-taking app for personal sensemaking.

- **cognitively-informed** - Supports focus, nonlinearity, and associative connectivity.
- **process-oriented** - Facilitates flow and organic thinking.
- **semiotic** - Mediates concept through a monistic, contextual semiotic web.

## Documentation

- [Overview](https://github.com/cybersemics/em/wiki/Docs) - An overview of the architecture, data structures, and tips for contributors.
- [Roadmap](https://github.com/cybersemics/em/wiki/Roadmap) - A high-level overview of the project, including vision and objectives.

## Setup

Install dependencies:

```
yarn
```

Start the dev server for local development:

```sh
yarn start
```

## Testing

There are two testing scripts:

- `yarn test` - Unit tests covering Redux actions, reducers, util, components with react-testing-library on JSDOM.
- `yarn test:puppeteer` - Puppeteer tests will test realistic user behavior against a headless Chrome instance. Requires Docker for platform-independent execution.

### Windows

You will need the Bash CLI on your system to run the Puppeteer tests on Windows.

There are two ways to run bash on Windows:

- Windows Subsystem for Linux (WSL)
  1. Install Ubuntu in your Windows Linux Subsystem. (Search on google for installation guide.)
  2. Run Ubuntu and you will have bash available by default.
  3. `yarn` and `yarn start` as above.
- Git Bash
  1. Install git with bash cli in windows.
  2. Open the code repository in bash cli.
  3. `yarn` and `yarn start` as above.

## Native App Development

**em** runs on iOS and Android using [Capacitor](https://capacitorjs.com/).

### Installation

With Node.js 24 or later, run `yarn` to install dependencies. Then run the command for your platform.

| Platform   | Prerequisites              | Command            |
| ---------- | -------------------------- | ------------------ |
| iOS 17+    | Xcode and CocoaPods        | `yarn cap:ios`     |
| Android 9+ | Android Studio with JDK 21 | `yarn cap:android` |

The command opens your IDE. Select a device or simulator and press **Run**.

### Development builds

By default, em opens **main**, the latest published version of the app. It checks for updates on launch and remembers the last build you opened.

Touch and hold **em** on the Home Screen and choose **Change Build**.

- **Local development** — Run `yarn start` on a computer on the same network and select your branch under **Nearby Dev Servers**. Web changes reload automatically.
- **Testing a PR** — Choose a PR with a deployed preview, enter its number or scan its preview QR code. You can do this without a local checkout or dev server.
- **Returning to main** — Select **main**.

Repeat the installation steps when native code, plugins or build configuration change.

For troubleshooting information and instructions on how to create production builds of the app for testing, read [`docs/capacitor.md`](docs/capacitor.md).

## Deployment

em is an offline-first app that can run on a static web server.

Environment variables are set in the appropriate .env file: `.env.development` and `.env.production`. Only `.env.production` is kept in source control. Environment variables that are prepended with `VITE_` will be bundled with the build and available client-side.

```sh
# Build the static HTML/CSS/JS app in the /build directory
yarn build

# Run the static build with npx serve -s build -l 3000
yarn servebuild
```

Deploy with Vercel:

```sh
npm install -g vercel

yarn deploy:dev
```

## Component Hierarchy

To the user, a thought just consists of a bullet, text, and superscript indicating the number of contexts the thought appears in. The component hierarchy, however, consists of several components that control positioning (LayoutTree), window virtualization (VirtualThought), and superscript positioning (ThoughtAnnotation). The deep hierarchy ensures that if a thought is hidden, complex selectors and other computations are short-circuited.

```
└─Content
  └─LayoutTree
    └─VirtualThought
      └─Subthought
        └─Thought
          ├─Bullet
          └─StaticThought
            ├─ThoughtAnnotationContainer
            │ └─ThoughtAnnotation
            │   └─StaticSuperscript
            └─Editable
```

- `<Content>` - Root container that defines the margins of the thoughtspace and handles clicking on empty space.
- `<LayoutTree>` - Renders all visible thoughts as absolutely positioned siblings to allow for conditional rendering of ancestors, list virtualization, and animation across levels.
- `<VirtualThought>` - Conditionally renders a shim when the thought is hidden by autofocus. The shim is a simple div with a height attribute matching the thought's height.
- `<Subthought>`
- `<Thought>` - Renders the Bullet and the Thought.
- `<Bullet>` - This is, unsurprisingly, the bullet of the thought.
- `<StaticThought>` - Contains the Editable and ThoughtAnnotation.
- `<ThoughtAnnotationContainer>` - Conditionally renders the ThoughtAnnotation only when needed.
- `<ThoughtAnnotation>` - A non-interactive, hidden clone of the Thought that is used to position the Superscript at the end of the Thought. This is needed because the Thought has an extended click area, while the Superscript needs to be rendered flush to the right edge of the text.
- `<StaticSuperscript>` - Renders the number of contexts a thought appears in as a superscript.
- `<Editable>` - Renders the thought text as a content-editable and handles live editing, throttled updates, selection, pasting, and all other editing capacities.

## Styles

This project uses [PandaCSS](https://panda-css.com/) for styling. Styles are automatically generated from ts files at compile-time when the dev server is running.

- Prefer inline styles, e.g. `css({ margin: '10px', padding: '10px' })`
- Define recipes for complex shared styles.
- If the styles get out of sync, restart the dev server or run `panda codegen`.

See: https://panda-css.com/docs/concepts/writing-styles

## Custom Dependencies

Every dependency resolves to the npm registry, which `yarn lint:lockfile` enforces, so `yarn install` needs no other host. Two mechanisms in `package.json` customize what gets installed:

- `resolutions` overrides the version of a transitive dependency.
- `yarn patch` applies the patches in [`.yarn/patches`](.yarn/patches) to a package after it is fetched. [`.yarn/patches/README.md`](.yarn/patches/README.md) describes each patch and how to add another.

A package that ships without TypeScript types gets its declarations in [`src/@types`](src/@types), e.g. [`page-lifecycle.d.ts`](src/@types/page-lifecycle.d.ts), rather than being replaced by a typed fork.
