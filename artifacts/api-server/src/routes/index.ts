import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import projectsRouter from "./projects";
import ingestRouter from "./ingest";
import metricsRouter from "./metrics";
import alertsRouter from "./alerts";
import dashboardRouter from "./dashboard";

const router: IRouter = Router();

// Health
router.use(healthRouter);

// Auth
router.use("/auth", authRouter);

// Projects CRUD
router.use("/projects", projectsRouter);

// Trace ingestion (API key auth)
router.use("/ingest", ingestRouter);

// Metrics per project
router.use("/projects/:id/metrics", metricsRouter);

// Alerts + alert events per project
router.use("/projects/:id/alerts", alertsRouter);
router.use("/projects/:id/alert-events", alertsRouter);

// Dashboard overview
router.use("/dashboard", dashboardRouter);

export default router;
