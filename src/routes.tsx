import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, type RouteObject } from "react-router";
import App from "./App";
import Account from "./pages/Account";
import History from "./pages/History";
import Home from "./pages/Home";
import Journal from "./pages/Journal";
import LeavePage from "./pages/Leave";
import Jobs from "./pages/Jobs";
import Report from "./pages/Report";
import Dashboard from "./pages/admin/Dashboard";

const Stats = lazy(() => import("./pages/admin/Stats"));
const Excel = lazy(() => import("./pages/admin/Excel"));
const Schedule = lazy(() => import("./pages/Schedule"));
const NoShow = lazy(() => import("./pages/NoShow"));
const Settings = lazy(() => import("./pages/admin/Settings"));
const AnalysisLayout = lazy(() => import("./pages/analysis/Layout"));
const Team = lazy(() => import("./pages/analysis/Team"));
const Part = lazy(() => import("./pages/analysis/Part"));
const Person = lazy(() => import("./pages/analysis/Person"));
const More = lazy(() => import("./pages/analysis/More"));
const wait = (el: ReactNode) => <Suspense fallback={<p className="p-8 text-[#5B7180]">불러오는 중…</p>}>{el}</Suspense>;

// Every page of the app is listed here, and only here. main.tsx builds the router from this
// array and exposes it as window.__baze.routes so the BAZE preview can list the pages.
export const routes: RouteObject[] = [
  {
    element: <App />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/report", element: <Report /> },
      { path: "/schedule", element: wait(<Schedule />), handle: { owner: true } },
      { path: "/leave", element: <LeavePage /> },
      { path: "/journal", element: <Journal />, handle: { owner: true } },
      { path: "/history", element: <History /> },
      { path: "/jobs", element: <Jobs /> },
      { path: "/noshow", element: wait(<NoShow />), handle: { owner: true } },
      { path: "/account", element: <Account /> },
      { path: "/admin", element: <Dashboard />, handle: { owner: true } },
      { path: "/admin/stats", element: wait(<Stats />), handle: { owner: true } },
      {
        path: "/admin/analysis", element: wait(<AnalysisLayout />), handle: { owner: true },
        children: [
          { index: true, element: wait(<Team />) },
          { path: "part", element: wait(<Part />) },
          { path: "person", element: wait(<Person />) },
          { path: "more", element: wait(<More />) },
        ],
      },
      { path: "/admin/excel", element: wait(<Excel />), handle: { owner: true } },
      { path: "/admin/settings", element: wait(<Settings />), handle: { owner: true } },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];
