import db from "../models/index.js";
import { recalculateCourseProgress } from "./UserbadgesService.js";
import { Op, Sequelize, QueryTypes } from "sequelize"; // ✅ direct import

const VideoProgress = db.Video_Progress;

const COMPLETION_THRESHOLD = 98;

// SQL + bound values are logged outside production so INSERT/UPDATE
// contents can be checked. Set VIDEO_PROGRESS_DEBUG=false to silence locally.
const DEBUG_SQL =
  process.env.VIDEO_PROGRESS_DEBUG === "true" ||
  (process.env.NODE_ENV !== "production" &&
    process.env.VIDEO_PROGRESS_DEBUG !== "false");

const sqlLogOptions = DEBUG_SQL
  ? {
      logging: (sql) => console.log("[video-progress] SQL:", sql),
      logQueryParameters: true,
    }
  : {};

// Logs once per process which database/table this model really writes to.
let targetLogged = false;
const logTargetOnce = () => {
  if (targetLogged || !DEBUG_SQL) return;
  targetLogged = true;
  const { database, host, port } = db.sequelize.config;
  console.log(
    `[video-progress] writing to ${database}@${host}:${port}, table "${VideoProgress.getTableName()}"`,
  );
};

// Rows written before audit columns existed have delStatus = NULL; treat
// NULL as active (same as before), only an explicit non-zero is deleted.
const isActiveRow = (row) =>
  row.delStatus === null ||
  row.delStatus === undefined ||
  Number(row.delStatus) === 0;

// Serialises saves for the same user + file inside this Node process.
// Without it, two simultaneous requests (e.g. the YouTube player's progress
// save and the completion save) both see "no row", both INSERT, and both
// trigger badge recalculation.
const saveLocks = new Map();
const runExclusive = async (key, task) => {
  const previous = saveLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  saveLocks.set(key, tail);

  await previous;
  try {
    return await task();
  } finally {
    release();
    if (saveLocks.get(key) === tail) saveLocks.delete(key);
  }
};

// export const saveVideoProgressService = async ({
//   UserID,
//   FileID,
//   CurrentTime,
//   Duration,
// }) => {
//   const watchPercentage = Duration > 0 ? (CurrentTime / Duration) * 100 : 0;

//   const isCompleted = watchPercentage >= 98;

//   let progress = await VideoProgress.findOne({
//     where: { UserID, FileID },
//   });

//   if (!progress) {
//     progress = await VideoProgress.create({
//       UserID,
//       FileID,
//       CurrentTime,
//       Duration,
//       WatchPercentage: watchPercentage,
//       IsCompleted: isCompleted,
//       LastWatchedAt: new Date(),
//     });
//   } else {
//     await progress.update({
//       CurrentTime,
//       Duration,
//       WatchPercentage: watchPercentage,
//       IsCompleted: isCompleted,
//       LastWatchedAt: new Date(),
//     });
//   }
//   console.log(
//     "🚀 ~ file: videoProgressService.js:35 ~ saveVideoProgressService ~ progress:",
//     progress.toJSON(),
//   );
//   // 🎯 AUTO BADGE CHECK

//   console.log(
//     "🚀 ~ file: videoProgressService.js:38 ~ saveVideoProgressService ~ isCompleted:",
//     UserID,
//   );
//   if (progress.IsCompleted) {
//     console.log(
//       "🚀 ~ file: videoProgressService.js:41 ~ saveVideoProgressService ~ Recalculating course progress for UserID:",
//       UserID,
//       "FileID:",
//       FileID,
//     );

//     await recalculateCourseProgress(UserID, FileID); // Assuming CourseID is 8 for now
//   }

//   return progress;
// };

export const saveVideoProgressService = async ({
  UserID,
  FileID,
  CurrentTime,
  Duration,
  AuthUserID,
}) => {
  logTargetOnce();

  const watchPercentage = Duration > 0 ? (CurrentTime / Duration) * 100 : 0;
  const isCompleted = watchPercentage >= COMPLETION_THRESHOLD;
  // Audit columns are VARCHAR(255); store the numeric UserID as text explicitly.
  const auditUser = String(AuthUserID);

  const { progress, becameCompleted } = await runExclusive(
    `${UserID}:${FileID}`,
    async () => {
      const now = new Date();

      const existingRows = await VideoProgress.findAll({
        where: { UserID, FileID },
        order: [["ProgressID", "DESC"]],
        ...sqlLogOptions,
      });

      // Completed if ANY active row for this user+file is completed, so a
      // duplicate row left by an earlier race cannot "un-complete" a video.
      const wasCompleted = existingRows.some(
        (row) => isActiveRow(row) && Boolean(row.IsCompleted),
      );

      let progressID;

      if (existingRows.length === 0) {
        const created = await VideoProgress.create(
          {
            UserID,
            FileID,
            CurrentTime,
            Duration,
            WatchPercentage: watchPercentage,
            IsCompleted: isCompleted,
            LastWatchedAt: now,
            AuthAdd: auditUser,
            AddOnDt: now,
            delStatus: 0,
          },
          sqlLogOptions,
        );
        progressID = created.ProgressID;
      } else {
        // Update the latest row only. AuthAdd / AddOnDt are not touched here.
        progressID = existingRows[0].ProgressID;
        const [affectedRows] = await VideoProgress.update(
          {
            CurrentTime,
            Duration,
            WatchPercentage: watchPercentage,
            IsCompleted: wasCompleted || isCompleted,
            LastWatchedAt: now,
            AuthLstEdt: auditUser,
            editOnDt: now,
            delStatus: 0,
          },
          { where: { ProgressID: progressID }, ...sqlLogOptions },
        );
        if (DEBUG_SQL) {
          // With Sequelize's MySQL connection flags this counts matched rows,
          // so 0 means the row was not found. The re-read below is the
          // authoritative check either way.
          console.log(
            `[video-progress] UPDATE ProgressID=${progressID} affectedRows=${affectedRows}`,
          );
        }
      }

      // Re-read from the same table to confirm what was persisted.
      const saved = await VideoProgress.findByPk(progressID, sqlLogOptions);
      if (!saved) {
        throw new Error(
          `Video progress row ${progressID} not found after save (UserID=${UserID}, FileID=${FileID})`,
        );
      }

      if (DEBUG_SQL) {
        const s = saved.toJSON();
        console.log("[video-progress] persisted:", {
          ProgressID: s.ProgressID,
          UserID: s.UserID,
          FileID: s.FileID,
          IsCompleted: s.IsCompleted,
          AuthAdd: s.AuthAdd,
          AddOnDt: s.AddOnDt,
          AuthLstEdt: s.AuthLstEdt,
          editOnDt: s.editOnDt,
          delStatus: s.delStatus,
        });
      }

      return {
        progress: saved,
        becameCompleted: !wasCompleted && Boolean(saved.IsCompleted),
      };
    },
  );

  // Recalculate only on the incomplete -> complete transition. Saves are
  // serialised above, so concurrent requests for the same video cannot both
  // see the transition.
  if (becameCompleted) {
    try {
      await recalculateCourseProgress(UserID, FileID);
    } catch (error) {
      // The progress row is already saved; a badge failure must not make the
      // client think the completion was lost. The next completion recalculates.
      console.error(
        `[video-progress] recalculateCourseProgress failed for UserID=${UserID}, FileID=${FileID}:`,
        error,
      );
    }
  }

  return progress;
};

export const getVideoProgressService = async (UserID, FileID) => {
  const progress = await VideoProgress.findOne({
    where: { UserID, FileID },
  });

  if (!progress) {
    return {
      CurrentTime: 0,
      WatchPercentage: 0,
      IsCompleted: false,
    };
  }

  return progress;
};

const isYoutubeUrl = (filePath) => {
  if (!filePath) return false;
  return filePath.includes("youtube.com") || filePath.includes("youtu.be");
};

// export const getSubmoduleCompletionStatusService = async (moduleID, userID) => {
//   try {
//     // =========================
//     // STEP 1: Get Submodules
//     // =========================
//     const subModules = await db.LMSSubModulesDetails.findAll({
//       where: { ModuleID: moduleID, delStatus: 0 },
//       attributes: ["SubModuleID", "SubModuleName", "SortingOrder"],
//       order: [["SortingOrder", "ASC"]],
//     });

//     if (!subModules.length) return [];

//     const subModuleIDs = subModules.map((sm) => sm.SubModuleID);

//     // =========================
//     // STEP 2: Get Units
//     // =========================
//     const units = await db.LMSUnitsDetails.findAll({
//       where: {
//         SubModuleID: { [Op.in]: subModuleIDs },
//         delStatus: 0,
//       },
//       attributes: ["UnitID", "SubModuleID"],
//     });

//     if (!units.length) {
//       return subModules.map((sm) => ({
//         SubModuleID: sm.SubModuleID,
//         SubModuleName: sm.SubModuleName,
//         IsCompleted: false,
//         totalVideos: 0,
//         completedVideos: 0,
//       }));
//     }

//     const unitIDs = units.map((u) => u.UnitID);

//     // Map Unit → Submodule
//     const unitToSubModule = {};
//     units.forEach((u) => {
//       unitToSubModule[u.UnitID] = u.SubModuleID;
//     });

//     // =========================
//     // STEP 3: Get Files (ONLY VIDEOS)
//     // =========================
//     const files = await db.LMSFilesDetails.findAll({
//       where: {
//         UnitID: { [Op.in]: unitIDs },
//         delStatus: 0,
//       },
//       attributes: ["FileID", "UnitID", "FilePath"],
//     });

//     if (!files.length) {
//       return subModules.map((sm) => ({
//         SubModuleID: sm.SubModuleID,
//         SubModuleName: sm.SubModuleName,
//         IsCompleted: false,
//         totalVideos: 0,
//         completedVideos: 0,
//       }));
//     }

//     // =========================
//     // STEP 4: FILTER ONLY VIDEO FILES
//     // =========================
//     const isVideo = (filePath) => {
//       if (!filePath) return false;

//       const path = filePath.toLowerCase();

//       return (
//         path.includes("youtube") ||
//         path.includes("video") ||
//         path.includes("mp4") ||
//         path.includes("webm") ||
//         path.includes("ogg")
//       );
//     };

//     const videoFiles = files.filter((f) => isVideo(f.FilePath));

//     const videoFileIDs = videoFiles.map((f) => f.FileID);

//     if (!videoFileIDs.length) {
//       return subModules.map((sm) => ({
//         SubModuleID: sm.SubModuleID,
//         SubModuleName: sm.SubModuleName,
//         IsCompleted: false,
//         totalVideos: 0,
//         completedVideos: 0,
//       }));
//     }

//     // =========================
//     // STEP 5: Fetch Video Progress
//     // =========================
//     const videoProgressRows = await db.Video_Progress.findAll({
//       where: {
//         UserID: userID,
//         FileID: { [Op.in]: videoFileIDs },
//       },
//       attributes: ["FileID", "IsCompleted"],
//     });

//     // =========================
//     // STEP 6: Build Completion Map
//     // =========================
//     const videoCompletionMap = {};

//     videoProgressRows.forEach((p) => {
//       if (Number(p.IsCompleted) === 1) {
//         videoCompletionMap[p.FileID] = true;
//       }
//     });

//     // =========================
//     // STEP 7: Map Videos to Submodules
//     // =========================
//     const subModuleVideos = {};
//     subModuleIDs.forEach((id) => {
//       subModuleVideos[id] = [];
//     });

//     videoFiles.forEach((f) => {
//       const smID = unitToSubModule[f.UnitID];
//       if (smID !== undefined) {
//         subModuleVideos[smID].push(f.FileID);
//       }
//     });

//     // =========================
//     // STEP 8: Final Calculation
//     // =========================
//     const result = subModules.map((sm) => {
//       const vids = subModuleVideos[sm.SubModuleID] || [];
//       const totalVideos = vids.length;

//       let completedCount = 0;
//       vids.forEach((vid) => {
//         if (videoCompletionMap[vid]) completedCount++;
//       });

//       const IsCompleted = totalVideos > 0 && completedCount === totalVideos;

//       return {
//         SubModuleID: sm.SubModuleID,
//         SubModuleName: sm.SubModuleName,
//         IsCompleted,
//         totalVideos,
//         completedVideos: completedCount,
//       };
//     });

//     return result;
//   } catch (error) {
//     console.error("Error in getSubmoduleCompletionStatusService:", error);
//     throw error;
//   }
// };

// export const getSubmoduleCompletionStatusService = async (moduleID, userID) => {
//   try {
//     const result = await db.sequelize.query(
//       `
//      SELECT
//     sub.SubModuleID,
//     sub.SubModuleName,
//     sub.totalFiles,
//     sub.completedFiles,

//     CASE
//         WHEN sub.totalFiles > 0 AND sub.completedFiles = sub.totalFiles THEN 1
//         ELSE 0
//     END AS IsCompleted

// FROM (
//     SELECT
//         sm.SubModuleID,
//         sm.SubModuleName,
//         sm.SortingOrder,

//         COUNT(DISTINCT f.FileID) AS totalFiles,

//        COUNT(DISTINCT
//     CASE
//         -- 🎥 YOUTUBE / VIDEO (STRICT)
//         WHEN (
//             LOWER(f.FilePath) LIKE '%youtube%'
//             OR LOWER(f.FilePath) LIKE '%youtu.be%'
//         )
//         THEN
//             CASE
//                 WHEN vp.IsCompleted = 1 THEN f.FileID
//                 ELSE NULL
//             END

//         -- 📄 OTHER FILES
//         ELSE
//             CASE
//                 WHEN lp.FileID IS NOT NULL THEN f.FileID
//                 ELSE NULL
//             END
//     END
// ) AS completedFiles

//     FROM submodulesdetails sm

//     LEFT JOIN unitsdetails u
//         ON u.SubModuleID = sm.SubModuleID
//         AND u.delStatus = 0

//     LEFT JOIN filesdetails f
//         ON f.UnitID = u.UnitID
//         AND f.delStatus = 0

//     -- 🎥 VIDEO PROGRESS
//     LEFT JOIN (
//         SELECT FileID, UserID, MAX(IsCompleted) as IsCompleted
//         FROM videoprogress
//         GROUP BY FileID, UserID
//     ) vp
//         ON vp.FileID = f.FileID
//         AND vp.UserID = :userID

//     -- 📄 FILE PROGRESS
//     LEFT JOIN (
//         SELECT DISTINCT FileID, UserID
//         FROM userlmsprogress
//         WHERE delStatus = 0
//     ) lp
//         ON lp.FileID = f.FileID
//         AND lp.UserID = :userID

//     WHERE
//         sm.ModuleID = 1
//         AND sm.delStatus = 0

//     GROUP BY
//         sm.SubModuleID,
//         sm.SubModuleName,
//         sm.SortingOrder

//     ORDER BY
//         sm.SortingOrder ASC
// ) AS sub;
//       `,
//       {
//         replacements: { moduleID, userID },
//         type: QueryTypes.SELECT,
//       },
//     );

//     return result;
//   } catch (error) {
//     console.error("Error in getSubmoduleCompletionStatusService:", error);
//     throw error;
//   }
// };

export const getSubmoduleCompletionStatusService = async (moduleID, userID) => {
  try {
    const result = await db.sequelize.query(
      `
  SELECT 
      sub.SubModuleID,
      sub.SubModuleName,
      sub.totalFiles,
      sub.completedFiles,

      CASE 
          WHEN sub.totalFiles > 0 
               AND sub.completedFiles = sub.totalFiles
          THEN 1
          ELSE 0
      END AS IsCompleted,

      -- Certificate only on first row
      CASE
          WHEN ROW_NUMBER() OVER (ORDER BY sub.SortingOrder) = 1
          THEN qr.certificatePath
          ELSE NULL
      END AS certificatePath,

      -- Grade only on first row
      CASE
          WHEN ROW_NUMBER() OVER (ORDER BY sub.SortingOrder) = 1
          THEN qr.Grade
          ELSE NULL
      END AS Grade

  FROM (
      SELECT
          sm.SubModuleID,
          sm.SubModuleName,
          sm.SortingOrder,

          COUNT(DISTINCT f.FileID) AS totalFiles,

          COUNT(
              DISTINCT CASE
                  WHEN vp.IsCompleted = 1
                       OR lp.FileID IS NOT NULL
                  THEN f.FileID
              END
          ) AS completedFiles

      FROM submodulesdetails sm

      LEFT JOIN unitsdetails u
          ON u.SubModuleID = sm.SubModuleID
          AND u.delStatus = 0

      LEFT JOIN filesdetails f
          ON f.UnitID = u.UnitID
          AND f.delStatus = 0

      -- Video Progress
      LEFT JOIN (
          SELECT
              FileID,
              UserID,
              MAX(IsCompleted) AS IsCompleted
          FROM videoprogress
          GROUP BY FileID, UserID
      ) vp
          ON vp.FileID = f.FileID
          AND vp.UserID = :userID

      -- LMS Progress
      LEFT JOIN (
          SELECT DISTINCT
              FileID,
              UserID
          FROM userlmsprogress
          WHERE delStatus = 0
      ) lp
          ON lp.FileID = f.FileID
          AND lp.UserID = :userID

      WHERE
          sm.ModuleID = :moduleID
          AND sm.delStatus = 0

      GROUP BY
          sm.SubModuleID,
          sm.SubModuleName,
          sm.SortingOrder

  ) sub

  -- Fetch latest certificate and grade
  LEFT JOIN (
      SELECT
          certificatePath,
          Grade
      FROM quiz_result
      WHERE userId = :userID
        AND isPass = 1
        AND delStatus = 0
        AND certificatePath IS NOT NULL
      ORDER BY AddOnDt DESC
      LIMIT 1
  ) qr ON 1 = 1

  ORDER BY sub.SortingOrder;
  `,
      {
        replacements: {
          moduleID,
          userID,
        },
        type: QueryTypes.SELECT,
      },
    );

    return result;

  } catch (error) {
    console.error("Error in getSubmoduleCompletionStatusService:", error);
    throw error;
  }
};
