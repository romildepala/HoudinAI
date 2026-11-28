import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import Instructions from "@/pages/instructions";
import Pack from "@/pages/pack";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/instructions" component={Instructions} />
      <Route path="/pack" component={Pack} />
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
