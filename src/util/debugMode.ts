/** Returns true when the URL has a `debug` query param (`?debug`), which shows developer tools such as the alert demo panel. */
const debugMode = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') != null

export default debugMode
