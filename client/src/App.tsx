import { Switch, Route, useLocation } from "wouter";
import { useEffect } from "react";
import { trackRoute } from "@/lib/analytics";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import Instructions from "@/pages/instructions";
import Pack from "@/pages/pack";
import Control from "@/pages/control";
import ShowLink from "@/pages/show-link";

function Router() {
  const [location] = useLocation();
  // Keeps session replay off on private pages (e.g. /instructions).
  useEffect(() => trackRoute(location), [location]);

  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/instructions" component={Instructions} />
      <Route path="/pack" component={Pack} />
      <Route path="/control" component={Control} />
      <Route path="/s/:token" component={ShowLink} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router />
      <Toaster />
    </QueryClientProvider>
  );
}

export default App;
