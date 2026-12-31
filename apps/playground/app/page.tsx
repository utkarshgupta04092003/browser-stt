import { Demo } from "../components/demo/demo";
import { Integration } from "../components/integration";
import { Landing } from "../components/landing";
import { Privacy } from "../components/privacy";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";

export default function Page() {
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <SiteHeader />
      <main>
        <Landing />
        <Demo />
        <Privacy />
        <Integration />
      </main>
      <SiteFooter />
    </div>
  );
}
