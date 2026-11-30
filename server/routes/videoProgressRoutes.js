import express from "express";
import {
  saveVideoProgress,
  getVideoProgress,
  getSubmoduleCompletionStatus,
} from "../controllers/videoProgressController.js";
import { fetchUser } from "../middleware/fetchUser.js";

const router = express.Router();

router.post("/save", fetchUser, saveVideoProgress);

// :userId is kept for the existing client URL but ignored; the user comes from the token.
router.get("/:userId/:fileId", fetchUser, getVideoProgress);

router.post("/getSubmoduleCompletionStatus", fetchUser, getSubmoduleCompletionStatus);

export default router;