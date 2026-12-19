import { Component, Suspense, type ReactNode } from "react";

/** Keep the surrounding route shell usable when a split asset fails to load. */
export class RouteLoadBoundary extends Component<{ children: ReactNode; loading: ReactNode; failed: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  override render() {
    return this.state.failed ? this.props.failed : <Suspense fallback={this.props.loading}>{this.props.children}</Suspense>;
  }
}
