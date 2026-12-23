import { configure } from '@testing-library/react';

// CI runs these suites beside the API's database suites; under that load a screen can take more
// than the default 1 s to settle, so `findBy…` and `waitFor` wait up to 5 s.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no scrolling; the router resets it on every navigation.
window.scrollTo = () => undefined;
