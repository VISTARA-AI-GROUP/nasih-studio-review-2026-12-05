import React from 'react';
interface Props { children: React.ReactNode; resetKey?: string; lang?: 'ar' | 'en'; }
export class ViewErrorBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Props) { if (previous.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    const ar = this.props.lang === 'ar' || document.documentElement.lang === 'ar';
    return <section role="alert" data-view-error className="m-4 rounded-xl border border-amber-300 bg-amber-50 p-5 text-slate-900">
      <p>{ar ? 'تعذر عرض هذه الصفحة. باقي التطبيق متاح.' : 'This view is unavailable. The rest of the app is available.'}</p>
      <button className="m-2 underline" onClick={() => this.setState({ failed: false })}>{ar ? 'إعادة المحاولة' : 'Retry'}</button>
      <a className="m-2 underline" href="#discover">{ar ? 'الفرص' : 'Opportunities'}</a><a className="m-2 underline" href="#home">{ar ? 'الرئيسية' : 'Home'}</a>
    </section>;
  }
}
