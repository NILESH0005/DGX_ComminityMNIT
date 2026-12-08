import {
  saveVideoProgressService,
  getVideoProgressService,
  getSubmoduleCompletionStatusService,
} from "../services/videoProgressService.js";

export const saveVideoProgress = async (req, res) => {
  try {
    // UserID comes only from the verified token (fetchUser middleware).
    // req.user.id is the email; req.user.uniqueId is the numeric UserID.
    // Any UserID in the request body is ignored.
    const UserID = Number(req.user?.uniqueId);
    const AuthUserID = UserID;

    const FileID = Number(req.body?.FileID);
    const CurrentTime = Number(req.body?.CurrentTime);
    const Duration = Number(req.body?.Duration);

    if (
      !Number.isInteger(UserID) ||
      UserID <= 0 ||
      !Number.isInteger(FileID) ||
      FileID <= 0 ||
      !Number.isFinite(CurrentTime) ||
      !Number.isFinite(Duration) ||
      CurrentTime < 0 ||
      Duration < 0
    ) {
      console.warn("[video-progress] save rejected: invalid input", {
        UserID,
        FileID: req.body?.FileID,
        CurrentTime: req.body?.CurrentTime,
        Duration: req.body?.Duration,
      });

      return res.status(400).json({
        success: false,
        message: "Invalid UserID, FileID, CurrentTime or Duration",
      });
    }

    console.log("[video-progress] save request", {
      UserID,
      FileID,
      CurrentTime,
      Duration,
    });

    const progress = await saveVideoProgressService({
      UserID,
      FileID,
      CurrentTime,
      Duration,
      AuthUserID,
    });

    return res.status(200).json({
      success: true,
      data: progress,
      message: "Video progress saved",
    });
  } catch (error) {
    console.error("[video-progress] save failed:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to save video progress",
      error: error.message,
    });
  }
};

export const getVideoProgress = async (req, res) => {
  try {
    // The user comes from the token (fetchUser), not from the URL, so one
    // user cannot read another user's progress.
    const userId = Number(req.user?.uniqueId);
    const fileId = Number(req.params.fileId);

    if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(fileId)) {
      return res.status(400).json({ success: false, message: "Invalid user or file" });
    }

    const progress = await getVideoProgressService(userId, fileId);

    res.json({
      success: true,
      data: progress,
    });
  } catch (error) {
    console.error("Get progress error:", error);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const getSubmoduleCompletionStatus = async (req, res) => {
  try {
    const { moduleID } = req.body;
    const userID = req.user?.uniqueId;

    if (!moduleID) {
      return res.status(400).json({
        success: false,
        message: "moduleID is required",
      });
    }

    if (!userID) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const data = await getSubmoduleCompletionStatusService(moduleID, userID);

    return res.json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Controller error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    });
  }
};
