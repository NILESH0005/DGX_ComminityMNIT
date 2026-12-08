import db, { sequelize } from "../models/index.js";
import { Op, QueryTypes, Sequelize } from "sequelize";
import UserQueryReplies from "../models/UserQueryReplies.js";
import jwt from "jsonwebtoken";

import * as path from "node:path";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";

import axios from "axios";
import FormData from "form-data";
import dotenv from "dotenv";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

const envPath = path.resolve(currentDirectory, "../.env");

const dotenvResult = dotenv.config({
  path: envPath,
});

if (dotenvResult.error) {
  console.error("Failed to load server .env:", dotenvResult.error.message);
} else {
  console.log("Environment file loaded:", envPath);
  console.log(
    "CHATBOT_UPLOAD_URL loaded:",
    Boolean(process.env.CHATBOT_UPLOAD_URL),
  );
}

dotenv.config({
  path: path.resolve(currentDirectory, "../.env"),
});

const {
  LMSModulesDetails,
  LMSSubModulesDetails,
  LMSUnitsDetails,
  LMSFilesDetails,
  Group_Master,
  LMSUserProgress,
  User,
  ContentInteraction,
  ContentInteractionLog,
  User_Query_Table,
  User_Query_Replies,
  LMSApprovalTbl,
  Event_Master,
} = db;

export class LMSService {
  static async saveLearningMaterials(data, userEmail) {
    return await db.sequelize.transaction(async (t) => {
      // 🔹 Fetch user details first
      const user = await User.findOne({
        where: { EmailId: userEmail, delStatus: 0 },
        attributes: ["UserID", "Name"],
        transaction: t,
      });

      if (!user) {
        throw new Error("User not found, please login first.");
      }

      const cleanUserName = user.UserID; // ✅ use Name (not email)
      const userId = user.UserID;

      const maxOrder = await LMSModulesDetails.max("SortingOrder", {
        where: { delStatus: 0 },
        transaction: t,
      });

      const newOrder = (maxOrder || 0) + 1;

      const module = await LMSModulesDetails.create(
        {
          ModuleName: data.ModuleName,

          ModuleImagePath: data.ModuleImagePath
            ? typeof data.ModuleImagePath === "object"
              ? data.ModuleImagePath.filePath
              : data.ModuleImagePath
            : null,

          ModuleDescription: data.ModuleDescription || null,

          SortingOrder: newOrder,

          AuthAdd: cleanUserName,

          AddOnDt: new Date(),

          delStatus: 0,

          BatchID: data.BatchID ? parseInt(data.BatchID) : null,

          UITypeID: data.UITypeID ? parseInt(data.UITypeID) : null,

          EventType: data.EventID ? parseInt(data.EventID) : null,

          onBackShowSubModule: data.onBackShowSubModule ?? 0,

          LMSLevel: data.LMSLevel ? parseInt(data.LMSLevel) : null,

          LMSUserCategory: data.LMSUserCategory
            ? parseInt(data.LMSUserCategory)
            : null,

          ModuleTags: data.ModuleTags || null,

          hasCertificate: data.hasCertificate ?? 0,

          quizAccessOnSubModuleCompletion:
            data.quizAccessOnSubModuleCompletion ?? 1,

          // ✅ ADD THIS - Badge enabled flag
          isBadgeEnabled: data.isBadgeEnabled ?? 0,
        },
        { transaction: t },
      );

      await Group_Master.create(
        {
          group_name: data.ModuleName,
          group_category: "quizGroup",
          AuthAdd: cleanUserName,
          SubModuleID: module.ModuleID, // ✅ using Name
          AddOnDt: new Date(),
          delStatus: 0,
        },
        { transaction: t },
      );

      // === Loop Submodules ===
      for (let i = 0; i < (data.subModules || []).length; i++) {
        const sub = data.subModules[i];
        const subModule = await LMSSubModulesDetails.create(
          {
            SubModuleName: sub.SubModuleName,
            SubModuleImagePath: sub.SubModuleImagePath
              ? typeof sub.SubModuleImagePath === "object"
                ? sub.SubModuleImagePath.filePath
                : sub.SubModuleImagePath
              : null,
            SubModuleDescription: sub.SubModuleDescription || null,
            ModuleID: module.ModuleID,
            SortingOrder: i + 1, // ✅ ADD THIS
            AuthAdd: cleanUserName,
            AddOnDt: new Date(),
            delStatus: 0,
          },
          { transaction: t },
        );

        const baseUrl = process.env.FRONTEND_URL || "http://localhost:5173";
        const tokenPayload = {
          moduleId: module.ModuleID,
          subModuleId: subModule.SubModuleID,
        };

        const token = jwt.sign(tokenPayload, process.env.AUTO_LOGIN_SECRET, {
          expiresIn: "365d",
        });
        const autoLoginLink = `${baseUrl}/auto-login?token=${token}`;
        await subModule.update(
          {
            AutoLoginLink: autoLoginLink,
          },
          { transaction: t },
        );

        await Group_Master.create(
          {
            group_name: sub.SubModuleName,
            group_category: "questionGroup",
            SubModuleID: subModule.SubModuleID,
            AuthAdd: cleanUserName, // ✅ using Name
            AddOnDt: new Date(),
            delStatus: 0,
          },
          { transaction: t },
        );

        // === Loop Units ===
        for (let j = 0; j < (sub.Units || []).length; j++) {
          const unit = sub.Units[j];
          const unitObj = await LMSUnitsDetails.create(
            {
              UnitName: unit.UnitName,
              UnitImg: unit.UnitImg || null,
              UnitDescription: unit.UnitDescription || null,
              SubModuleID: subModule.SubModuleID,
              SortingOrder: j + 1, // ✅ ADD THIS
              AuthAdd: cleanUserName,
              AddOnDt: new Date(),
              delStatus: 0,
            },
            { transaction: t },
          );

          for (let k = 0; k < (unit.Files || []).length; k++) {
            const file = unit.Files[k];
            await LMSFilesDetails.create(
              {
                FilesName: file.customFileName || file.FilesName,
                FilePath: file.FilePath,
                FileType: file.FileType,
                UnitID: unitObj.UnitID,
                SortingOrder: k + 1, // ✅ ADD THIS
                AuthAdd: cleanUserName,
                AddOnDt: new Date(),
                delStatus: 0,
                Percentage: file.Percentage || 0,
                EstimatedTime: file.EstimatedTime || 0,
              },
              { transaction: t },
            );
          }
        }
      }

      await LMSApprovalTbl.create(
        {
          LMSID: module.ModuleID,
          ApprovalUserID: 0,
          ApprovalDate: null,
          Status: "Draft",
          Remark: "Not forwarded for approval.",
          AuthAdd: cleanUserName,
          AddOnDt: new Date(),
          AuthDel: null,
          delOnDt: null,
          AuthLstEdt: null,
          editOnDt: null,
          delStatus: 0,
        },
        { transaction: t },
      );

      return module;
    });
  }

  static async saveFileOrLink(unitId, userId, data) {
    console.log("userId:", userId);

    return await db.sequelize.transaction(async (t) => {
      // ✅ Step 1: Find the user by ID (ensure valid)
      const user = await db.User.findOne({
        where: {
          [Op.or]: [{ UserID: userId }, { id: userId }],
          [Op.or]: [{ delStatus: 0 }, { delStatus: null }],
        },
        transaction: t,
      });

      if (!user) throw new Error("User not found");

      const count = await db.LMSFilesDetails.count({
        where: { UnitID: unitId, delStatus: 0 },
        transaction: t,
      });

      const total = count + 1;
      const equalPercentage = (100 / total).toFixed(2);

      // ✅ Step 3: Update existing files with new percentage
      await db.LMSFilesDetails.update(
        { Percentage: equalPercentage },
        { where: { UnitID: unitId, delStatus: 0 }, transaction: t },
      );

      const maxOrder = await db.LMSFilesDetails.max("SortingOrder", {
        where: {
          UnitID: unitId,
          delStatus: 0,
        },
        transaction: t,
      });

      const nextSortingOrder = maxOrder ? maxOrder + 1 : 1;

      // ✅ Step 4: Create new file or link
      const fileData = {
        FilesName: data.FilesName,
        FilePath: data.FilePath,
        FileType: data.FileType,
        UnitID: unitId,
        AuthAdd: user.UserID, // <-- user ID saved here instead of name
        AddOnDt: new Date(),
        delStatus: 0,
        Percentage: equalPercentage,
        Description: data.Description || null,
        EstimatedTime: data.EstimatedTime || 0,
        SortingOrder: nextSortingOrder,
      };

      const newFile = await db.LMSFilesDetails.create(fileData, {
        transaction: t,
      });

      return newFile;
    });
  }

  static async uploadUpdatedFile(
    unitId,
    userId,
    file,
    description,
    sortingOrder,
    estimatedTime,
  ) {
    return await db.sequelize.transaction(async (t) => {
      const user = await db.User.findOne({
        where: {
          [Op.or]: [{ UserID: userId }, { id: userId }],
          [Op.or]: [{ delStatus: 0 }, { delStatus: null }],
        },
        transaction: t,
      });

      if (!user) throw new Error("User not found");

      const maxOrder = await db.LMSFilesDetails.max("SortingOrder", {
        where: {
          UnitID: unitId,
          delStatus: 0,
        },
        transaction: t,
      });

      const nextSortingOrder = maxOrder ? maxOrder + 1 : 1;

      const createdFile = await db.LMSFilesDetails.create(
        {
          FilesName: file.originalname,
          FilePath: `/uploads/${file.filename}`,
          FileType: file.mimetype,
          UnitID: unitId,
          AuthAdd: user.UserID,
          AddOnDt: new Date(),
          delStatus: 0,
          Description: description || null,
          SortingOrder: nextSortingOrder,
          EstimatedTime: estimatedTime || 0,
        },
        { transaction: t },
      );

      // ✅ Step 3: Fetch all active files for the unit
      const allFiles = await db.LMSFilesDetails.findAll({
        where: { UnitID: unitId, delStatus: 0 },
        transaction: t,
      });

      // ✅ Step 4: Distribute equal percentage
      const percentage = (100 / allFiles.length).toFixed(2);

      for (const f of allFiles) {
        await f.update({ Percentage: percentage }, { transaction: t });
      }
      return {
        FileID: createdFile.FileID,
        FilesName: createdFile.FilesName,
        FilePath: createdFile.FilePath,
        FileType: createdFile.FileType,
        Description: createdFile.Description,
        EstimatedTime: createdFile.EstimatedTime,
        UnitID: createdFile.UnitID,
        addedBy: user.Name,
        percentage,
        totalFiles: allFiles.length,
      };
    });
  }

  static async getModulesByEvent(eventId, options = {}) {
    try {
      // First verify the event exists
      const event = await Event_Master.findOne({
        where: {
          EventID: eventId,
          delStatus: 0,
        },
        attributes: ["EventID", "EventName"],
      });

      if (!event) {
        throw new Error("Event not found");
      }

      const whereClause = {
        EventType: eventId,
        delStatus: 0,
      };

      if (options.onlyBadgeEnabled === true) {
        whereClause.isBadgeEnabled = 1;
      } else if (options.onlyBadgeEnabled === false) {
        whereClause.isBadgeEnabled = 0;
      }

      const modules = await LMSModulesDetails.findAll({
        where: whereClause,
        attributes: [
          "ModuleID",
          "ModuleName",
          "ModuleDescription",
          "ModuleImagePath",
          "BatchID",
          "UITypeID",
          "EventType",
          "onBackShowSubModule",
          "quizAccessOnSubModuleCompletion",
          "hasCertificate",
          "isBadgeEnabled",
          "LMSLevel",
          "LMSUserCategory",
          "ModuleTags",
          "SortingOrder",
          "AddOnDt",
        ],
        order: [
          ["SortingOrder", "ASC"],
          ["ModuleName", "ASC"],
        ],
        limit: options.limit || null,
        offset: options.offset || null,
      });

      const modulesWithCount = await Promise.all(
        modules.map(async (module) => {
          const subModuleCount = await db.LMSSubModulesDetails.count({
            where: {
              ModuleID: module.ModuleID,
              delStatus: 0,
            },
          });

          return {
            ...module.toJSON(),
            SubModuleCount: subModuleCount,
          };
        }),
      );

      return {
        modules: modulesWithCount,
        total: modulesWithCount.length,
        event: {
          EventID: event.EventID,
          EventName: event.EventName,
        },
      };
    } catch (error) {
      console.error("Error in getModulesByEvent:", error);
      throw error;
    }
  }
}

export const checkModuleExists = async (moduleName) => {
  const existing = await LMSModulesDetails.findOne({
    where: {
      ModuleName: moduleName.trim(),
    },
  });

  if (existing) {
    return {
      success: true,
      exists: true,
      message: "Module already exists",
    };
  }

  return {
    success: true,
    exists: false,
    message: "Module does not exist",
  };
};

export class LMSViewsService {
  static async getSubModuleViews(userId) {
    console.log("🔥 API userId:", userId);
    try {
      const subModules = await LMSSubModulesDetails.findAll({
        where: { delStatus: 0 },
        attributes: ["SubModuleID", "SubModuleName", "ModuleID"],
        raw: true,
      });

      const results = await Promise.all(
        subModules.map(async (sub) => {
          // Count total views
          const totalViews = await ContentInteractionLog.count({
            where: {
              ProcessName: "LMS",
              reference: sub.SubModuleID,
              delStatus: 0,
              View: 1,
            },
          });

          // ✅ NEW: user-specific views
          let userViews = 0;

          if (userId) {
            userViews = await ContentInteractionLog.count({
              where: {
                ProcessName: "LMS",
                reference: sub.SubModuleID,
                UserID: userId, // 🔥 IMPORTANT
                delStatus: 0,
                View: 1,
              },
            });
          }
          const units = await LMSUnitsDetails.findAll({
            where: { SubModuleID: sub.SubModuleID, delStatus: 0 },
            attributes: ["UnitID"],
            raw: true,
          });

          const unitIDs = units.map((u) => u.UnitID);

          let totalTimeSpent = 0;
          if (unitIDs.length > 0) {
            const files = await LMSFilesDetails.findAll({
              where: { UnitID: unitIDs, delStatus: 0 },
              attributes: ["FileID"],
              raw: true,
            });

            const fileIDs = files.map((f) => f.FileID);

            if (fileIDs.length > 0) {
              const timeResult = await LMSUserProgress.findAll({
                where: {
                  FileID: fileIDs,
                  UserID: userId,
                  delStatus: 0,
                },
                attributes: [
                  [
                    Sequelize.fn("SUM", Sequelize.col("TimeSpentSeconds")),
                    "totalTime",
                  ],
                ],
                raw: true,
              });

              totalTimeSpent = Number(timeResult[0]?.totalTime) || 0;
            }
          }

          return {
            subModuleID: sub.SubModuleID,
            subModuleName: sub.SubModuleName,
            moduleID: sub.ModuleID,
            totalViews,
            totalTimeSpent,
            userViews,
          };
        }),
      );

      return results;
    } catch (error) {
      console.error("Error in getSubModuleViews:", error);
      throw new Error(error.message);
    }
  }

  // static async getSubModuleViews() {
  //   try {
  //     const subModules = await LMSSubModulesDetails.findAll({
  //       where: { delStatus: 0 },
  //       attributes: ["SubModuleID", "SubModuleName", "ModuleID"],
  //       raw: true,
  //     });

  //     // For each submodule, count views from Content_Interaction_Log
  //     const results = await Promise.all(
  //       subModules.map(async (sub) => {
  //         const totalViews = await ContentInteractionLog.count({
  //           where: {
  //             ProcessName: "LMS",
  //             reference: sub.SubModuleID,
  //             delStatus: 0,
  //             View: 1,
  //           },
  //         });

  //         return {
  //           subModuleID: sub.SubModuleID,
  //           subModuleName: sub.SubModuleName,
  //           moduleID: sub.ModuleID,
  //           totalViews,

  //         };
  //       })
  //     );
  //     return results;
  //   } catch (error) {
  //     console.error("Error in getSubModuleViews:", error);
  //     throw new Error(error.message);
  //   }
  // }

  /**
   * Module-wise total views (unique users)
   */
  // static async getModuleViews() {
  //   try {
  //     const modules = await LMSModulesDetails.findAll({
  //       where: { delStatus: 0 },
  //       attributes: ["ModuleID", "ModuleName"],
  //       raw: true,
  //     });

  //     const results = await Promise.all(
  //       modules.map(async (module) => {
  //         // Find all submodules under this module
  //         const subModules = await LMSSubModulesDetails.findAll({
  //           where: { ModuleID: module.ModuleID, delStatus: 0 },
  //           attributes: ["SubModuleID"],
  //           raw: true,
  //         });

  //         const subModuleIDs = subModules.map((s) => s.SubModuleID);

  //         if (subModuleIDs.length === 0) return { ...module, totalViews: 0 };

  //         // Count unique UserIDs across all submodules (distinct users)
  //         const [results] = await ContentInteractionLog.sequelize.query(
  //           `
  //           SELECT COUNT(DISTINCT UserID) AS uniqueUsers
  //           FROM Content_Interaction_Log
  //           WHERE ProcessName = 'LMS'
  //           AND delStatus = 0
  //           AND View = 1
  //           AND reference IN (:subModuleIDs)
  //         `,
  //           { replacements: { subModuleIDs } }
  //         );

  //         const totalViews = results?.[0]?.uniqueUsers || 0;

  //         return {
  //           moduleID: module.ModuleID,
  //           moduleName: module.ModuleName,
  //           totalViews,
  //         };
  //       })
  //     );

  //     return results;
  //   } catch (error) {
  //     console.error("Error in getModuleViews:", error);
  //     throw new Error(error.message);
  //   }
  // }
  static async getModuleViews() {
    try {
      const modules = await LMSModulesDetails.findAll({
        where: { delStatus: 0 },
        attributes: ["ModuleID", "ModuleName"],
        raw: true,
      });

      const results = await Promise.all(
        modules.map(async (module) => {
          // 1️⃣ Get submodules for this module
          const subModules = await LMSSubModulesDetails.findAll({
            where: { ModuleID: module.ModuleID, delStatus: 0 },
            attributes: ["SubModuleID"],
            raw: true,
          });

          const subModuleIDs = subModules.map((s) => s.SubModuleID);

          if (subModuleIDs.length === 0) {
            return {
              moduleID: module.ModuleID,
              moduleName: module.ModuleName,
              totalViews: 0,
              totalTimeSpent: 0,
              effectiveTimeSpent: 0,
              estimatedTimeTotal: 0,
              totalFiles: 0,
              completedFiles: 0,
              engagementPercentage: 0,
              avgRating: 0,
              ratingCount: 0,
            };
          }

          const [viewsResult] = await ContentInteractionLog.sequelize.query(
            `
          SELECT COUNT(DISTINCT UserID) AS uniqueUsers
          FROM Content_Interaction_Log
          WHERE ProcessName = 'LMS'
            AND delStatus = 0
            AND View = 1
            AND reference IN (:subModuleIDs)
          `,
            { replacements: { subModuleIDs } },
          );

          const totalViews = viewsResult?.[0]?.uniqueUsers || 0;

          const units = await LMSUnitsDetails.findAll({
            where: { SubModuleID: subModuleIDs, delStatus: 0 },
            attributes: ["UnitID"],
            raw: true,
          });

          const unitIDs = units.map((u) => u.UnitID);

          let totalTimeSpent = 0;
          let effectiveTimeSpent = 0;
          let totalEstimatedTime = 0;
          let totalFiles = 0;
          let completedFiles = 0;

          if (unitIDs.length > 0) {
            const files = await LMSFilesDetails.findAll({
              where: {
                UnitID: unitIDs,
                delStatus: 0,
                EstimatedTime: { [Sequelize.Op.not]: null },
              },
              attributes: ["FileID", "EstimatedTime"],
              raw: true,
            });

            const fileIDs = files.map((f) => f.FileID);
            totalFiles = files.length;

            totalEstimatedTime = files.reduce((sum, file) => {
              return sum + (Number(file.EstimatedTime) || 0);
            }, 0);

            if (fileIDs.length > 0) {
              // 6️⃣ Get time spent per file from userlmsprogress
              const timeResults = await LMSUserProgress.findAll({
                where: { FileID: fileIDs, delStatus: 0 },
                attributes: [
                  "FileID",
                  [
                    Sequelize.fn("SUM", Sequelize.col("TimeSpentSeconds")),
                    "fileTimeSpent",
                  ],
                ],
                group: ["FileID"],
                raw: true,
              });

              // Create a map of file times for quick lookup
              const fileTimeMap = {};
              timeResults.forEach((result) => {
                fileTimeMap[result.FileID] = Number(result.fileTimeSpent) || 0;
              });

              // 7️⃣ Calculate total and effective time spent
              files.forEach((file) => {
                const fileEstimatedTimeSeconds =
                  (Number(file.EstimatedTime) || 0) * 60;
                const userTimeSpent = fileTimeMap[file.FileID] || 0;

                totalTimeSpent += userTimeSpent;

                // Effective time = min(user time, estimated time)
                const effectiveTime = Math.min(
                  userTimeSpent,
                  fileEstimatedTimeSeconds,
                );
                effectiveTimeSpent += effectiveTime;

                // Check if file is completed (at least 80% of estimated time)
                if (userTimeSpent >= fileEstimatedTimeSeconds * 0.8) {
                  completedFiles++;
                }
              });
            }
          }

          // 8️⃣ Calculate engagement percentage
          const totalEstimatedTimeSeconds = totalEstimatedTime * 60;
          const engagementPercentage =
            totalEstimatedTimeSeconds > 0
              ? (effectiveTimeSpent / totalEstimatedTimeSeconds) * 100
              : 0;

          // 9️⃣ Get ratings
          const [ratingResult] = await ContentInteractionLog.sequelize.query(
            `SELECT 
            AVG(Rating) AS avgRating,
            COUNT(Rating) AS ratingCount
          FROM Content_Interaction
          WHERE Type = 'LMS'
            AND delStatus = 0
            AND Rating IS NOT NULL
            AND ReferenceId IN (:subModuleIDs)
          `,
            {
              replacements: { subModuleIDs },
              type: Sequelize.QueryTypes.SELECT,
            },
          );

          const avgRating = ratingResult?.avgRating
            ? Number(parseFloat(ratingResult.avgRating).toFixed(2))
            : 0;

          const ratingCount = ratingResult?.ratingCount || 0;

          return {
            moduleID: module.ModuleID,
            moduleName: module.ModuleName,
            totalViews,
            totalTimeSpent, // Raw total time spent
            effectiveTimeSpent, // Capped time (max = estimated time per file)
            estimatedTimeTotal: totalEstimatedTime, // in minutes
            totalFiles,
            completedFiles,
            engagementPercentage: Number(engagementPercentage.toFixed(2)),
            avgRating,
            ratingCount,
          };
        }),
      );

      return results;
    } catch (error) {
      console.error("Error in getModuleViews:", error);
      throw new Error(error.message);
    }
  }
}

export const getAllActiveFilesService = async () => {
  try {
    const query = `
      SELECT 
        f.FileID,
        f.FilesName,
        f.FilePath,
        f.FileType,
        f.UnitID,
        u.UnitName,
        f.Description,
        f.SortingOrder,
        f.EstimatedTime,
        f.Percentage,
        sm.SubModuleID,     
        sm.SubModuleName,
        m.ModuleID,
        m.ModuleName
      FROM FilesDetails f
      INNER JOIN UnitsDetails u ON f.UnitID = u.UnitID
      INNER JOIN SubModulesDetails sm ON u.SubModuleID = sm.SubModuleID
      INNER JOIN ModuleDetails m ON sm.ModuleID = m.ModuleID
      WHERE 
        f.delStatus = 0
        AND u.delStatus = 0
        AND sm.delStatus = 0
        AND m.delStatus = 0
      ORDER BY 
        m.ModuleID, sm.SubModuleID, u.UnitID, f.SortingOrder;
    `;

    const [results] = await sequelize.query(query);
    const BASE_URL = process.env.API_BASE_URL;
    const UPLOADS_URL = process.env.API_UPLOADS_URL || BASE_URL;

    const updatedResults = results.map((file) => {
      if (file.FileType === "link" || file.FilePath?.startsWith("http")) {
        return {
          ...file,
          FileURL: file.FilePath,
        };
      }

      return {
        ...file,
        FileURL: `${BASE_URL}/lms/download/${file.FileID}`,
        DirectFileURL: `${UPLOADS_URL}/${file.FilePath}`,
      };
    });

    return {
      success: true,
      data: updatedResults,
    };
  } catch (error) {
    console.error("Service Error (getAllActiveFiles):", error);
    return {
      success: false,
      message: "Database query failed while fetching active files",
    };
  }
};

export const getFileByIdService = async (FileID) => {
  try {
    const query = `
      SELECT 
        f.FileID,
        f.FilesName,
        f.FilePath,
        f.FileType,
        f.UnitID,
        f.Description,
        f.SortingOrder,
        f.EstimatedTime,
        f.Percentage,
        u.UnitName,
        sm.SubModuleName,
        sm.SubModuleID,
        m.ModuleName,
        m.ModuleID
      FROM FilesDetails f
      INNER JOIN UnitsDetails u ON f.UnitID = u.UnitID
      INNER JOIN SubModulesDetails sm ON u.SubModuleID = sm.SubModuleID
      INNER JOIN ModuleDetails m ON sm.ModuleID = m.ModuleID
      WHERE 
        f.FileID = ?
        AND f.delStatus = 0
        AND u.delStatus = 0
        AND sm.delStatus = 0
        AND m.delStatus = 0
    `;

    const [results] = await sequelize.query(query, {
      replacements: [FileID],
    });

    if (results.length === 0) {
      return {
        success: false,
        message: "File not found or inactive",
      };
    }

    const file = results[0];

    return {
      success: true,
      data: file,
    };
  } catch (error) {
    console.error("Service Error (getFileByIdService):", error);
    return {
      success: false,
      message: "Database query failed while fetching file details",
    };
  }
};

export const getSubModuleRatingService = async (userEmail, subModuleId) => {
  if (!subModuleId) {
    throw new Error("SubModule reference is required");
  }

  // ---------- 1. Average rating + count ----------
  const ratingStats = await ContentInteraction.findOne({
    attributes: [
      [Sequelize.fn("AVG", Sequelize.col("Rating")), "avgRating"],
      [Sequelize.fn("COUNT", Sequelize.col("Rating")), "ratingCount"],
    ],
    where: {
      Type: "LMS",
      ReferenceId: subModuleId,
      Rating: { [Sequelize.Op.ne]: null },
      delStatus: 0,
    },
    raw: true,
  });

  const avgRating = ratingStats?.avgRating ? Number(ratingStats.avgRating) : 0;

  const ratingCount = ratingStats?.ratingCount
    ? Number(ratingStats.ratingCount)
    : 0;

  // ---------- 2. Logged-in user rating ----------
  let myRating = null;

  if (userEmail) {
    const user = await User.findOne({
      where: { EmailId: userEmail, delStatus: 0 },
      attributes: ["UserID"],
      raw: true,
    });

    if (user) {
      const userRating = await ContentInteraction.findOne({
        attributes: ["Rating"],
        where: {
          Type: "LMS",
          ReferenceId: subModuleId,
          UserID: user.UserID,
          Rating: { [Sequelize.Op.ne]: null },
          delStatus: 0,
        },
        raw: true,
      });

      myRating = userRating?.Rating ?? null;
    }
  }

  return {
    avgRating: Number(avgRating.toFixed(1)),
    totalRatings: ratingCount, // ✅ MATCH FRONTEND
    myRating, // ✅ REQUIRED
  };
};

export const handleLmsSubmoduleRateAction = async (userEmail, postData) => {
  try {
    const subModuleId = postData.reference || postData.subModuleId;
    const ratingValue = postData.rating;

    if (!subModuleId) throw new Error("Invalid submodule reference");
    if (ratingValue === undefined || ratingValue < 0 || ratingValue > 5) {
      throw new Error("Invalid rating value. Must be between 0 and 5");
    }

    const user = await User.findOne({
      where: {
        EmailId: userEmail,
        delStatus: 0,
      },
      attributes: ["UserID", "Name", "EmailId"],
    });

    if (!user) throw new Error("User not found");

    const userId = user.UserID;
    const currentDate = new Date();

    const transaction = await User.sequelize.transaction();

    try {
      // ===== 1. Check if user already rated this submodule =====
      const existingRating = await ContentInteraction.findOne({
        where: {
          Type: "LMS",
          ReferenceId: subModuleId,
          UserID: userId,
          Rating: { [Sequelize.Op.ne]: null },
          delStatus: 0,
        },
        transaction,
      });

      if (existingRating) {
        await transaction.rollback();
        throw new Error(
          "You have already rated this submodule. You can rate only once.",
        );
      }

      // ===== 2. Find existing interaction row =====
      let mainInteraction = await ContentInteraction.findOne({
        where: {
          Type: "LMS",
          ReferenceId: subModuleId,
          UserID: userId,
          delStatus: 0,
        },
        transaction,
      });

      if (mainInteraction) {
        // Update rating
        await ContentInteraction.update(
          {
            Rating: ratingValue,
            AuthLstEdt: userId,
            editOnDt: currentDate,
          },
          {
            where: { Id: mainInteraction.Id },
            transaction,
          },
        );
      } else {
        // Create new interaction
        mainInteraction = await ContentInteraction.create(
          {
            Type: "LMS",
            ReferenceId: subModuleId,
            UserID: userId,
            Likes: 0,
            Dislikes: 0,
            Rating: ratingValue,
            View: 0,
            Repost: null,
            Comments: null,
            AuthAdd: userId,
            AuthDel: null,
            AuthLstEdt: null,
            delOnDt: null,
            AddOnDt: currentDate,
            editOnDt: null,
            delStatus: 0,
          },
          { transaction },
        );
      }

      // ===== 3. Create log entry =====
      await ContentInteractionLog.create(
        {
          ProcessName: "LMS",
          reference: subModuleId,
          UserID: userId,
          Likes: null,
          Dislike: null,
          Rating: ratingValue,
          View: null,
          Comments: null,
          Repost: null,
          AuthAdd: userId,
          AuthDel: null,
          AuthLstEdt: null,
          delOnDt: null,
          AddOnDt: currentDate,
          editOnDt: null,
          delStatus: 0,
        },
        { transaction },
      );

      await transaction.commit();

      return {
        success: true,
        data: {
          rated: true,
          rating: ratingValue,
          subModuleId,
          userId,
          interactionId: mainInteraction?.Id,
        },
        message: "Submodule rated successfully",
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  } catch (error) {
    console.error("LMS Rating Error:", error);
    throw error;
  }
};

export const getModuleRatingService = async (moduleId) => {
  if (!moduleId) {
    throw new Error("Module reference is required");
  }

  const ratingStats = await ContentInteraction.findOne({
    attributes: [
      [Sequelize.fn("AVG", Sequelize.col("Rating")), "avgRating"],
      [Sequelize.fn("COUNT", Sequelize.col("Rating")), "ratingCount"],
    ],
    include: [
      {
        model: LMSSubModulesDetails, // ✅ FIXED
        attributes: [],
        where: {
          ModuleID: moduleId,
          delStatus: 0,
        },
        required: true,
      },
    ],
    where: {
      Type: "LMS",
      Rating: { [Op.ne]: null },
      delStatus: 0,
    },
    raw: true,
  });

  const avgRating = ratingStats?.avgRating ? Number(ratingStats.avgRating) : 0;

  const ratingCount = ratingStats?.ratingCount
    ? Number(ratingStats.ratingCount)
    : 0;

  return {
    avgRating: Number(avgRating.toFixed(1)),
    totalRatings: ratingCount,
  };
};

export const createUserQuery = async (queryData, userId) => {
  try {
    const requiredFields = [
      "ModuleID",
      "SubModuleID",
      "UnitID",
      "FileID",
      "QueryText",
    ];
    const missingFields = requiredFields.filter(
      (field) => !queryData[field] && queryData[field] !== 0,
    );

    if (missingFields.length > 0) {
      console.warn(`Missing required fields: ${missingFields.join(", ")}`);
      return {
        status: 400,
        response: {
          success: false,
          data: {},
          message: `Missing required fields: ${missingFields.join(", ")}`,
        },
      };
    }

    if (queryData.QueryText.length > 1000) {
      console.warn("Query text exceeds 1000 characters");
      return {
        status: 400,
        response: {
          success: false,
          data: {},
          message: "Query text cannot exceed 1000 characters",
        },
      };
    }

    // Get module creator ID
    const module = await LMSModulesDetails.findOne({
      where: { ModuleID: queryData.ModuleID, delStatus: 0 },
      attributes: ["AuthAdd"],
    });

    const moduleCreatorId = module ? module.AuthAdd : null;

    const userQuery = await User_Query_Table.create({
      ModuleID: queryData.ModuleID,
      SubModuleID: queryData.SubModuleID,
      UnitID: queryData.UnitID,
      FileID: queryData.FileID,
      ModuleCreatorID: moduleCreatorId,
      UserID: userId,
      QueryText: queryData.QueryText,
      Status: "Pending",
      AuthAdd: userId.toString(),
      AddOnDt: new Date(),
      delStatus: 0,
    });

    console.log(`User query created successfully: ${userQuery.QueryID}`);

    return {
      status: 201,
      response: {
        success: true,
        data: {
          queryId: userQuery.QueryID,
          queryText: userQuery.QueryText,
          status: userQuery.Status,
          createdAt: userQuery.AddOnDt,
        },
        message: "Query submitted successfully!",
      },
    };
  } catch (error) {
    console.error("User query creation failed:", error);
    return {
      status: 500,
      response: {
        success: false,
        data: error,
        message: "Something went wrong while submitting the query",
      },
    };
  }
};

export const getUserQueries = async (filters = {}, userId, roleId) => {
  try {
    let whereConditions = "q.delStatus = 0";
    let replacements = {};

    const isUnitRequest =
      filters.moduleId ||
      filters.subModuleId ||
      filters.unitId ||
      filters.fileId;
    if (filters.moduleId) {
      whereConditions += " AND q.ModuleID = :moduleId";
      replacements.moduleId = filters.moduleId;
    }

    if (filters.subModuleId) {
      whereConditions += " AND q.SubModuleID = :subModuleId";
      replacements.subModuleId = filters.subModuleId;
    }

    if (filters.unitId) {
      whereConditions += " AND q.UnitID = :unitId";
      replacements.unitId = filters.unitId;
    }

    if (filters.fileId) {
      whereConditions += " AND q.FileID = :fileId";
      replacements.fileId = filters.fileId;
    }

    // =========================
    // ROLE-BASED ACCESS CONTROL
    // =========================
    if (roleId === 1) {
      // ✅ Admin → can see all queries
    } else if (roleId === 3) {
      // ✅ Module Creator → only their module queries
      whereConditions += " AND q.ModuleCreatorID = :userId";
      replacements.userId = userId;
    } else {
      // ✅ Normal User → only their queries
      whereConditions += " AND q.UserID = :userId";
      replacements.userId = userId;
    }

    // =========================
    // FINAL QUERY
    // =========================
    const query = `
      SELECT 
        q.QueryID AS queryId,
        q.ModuleID AS moduleId,
        q.SubModuleID AS subModuleId,
        q.UnitID AS unitId,
        q.FileID AS fileId,
        q.ModuleCreatorID AS moduleCreatorId,
        q.UserID AS userId,
        q.QueryText AS queryText,
        q.Status AS status,
        q.AddOnDt AS createdAt,
        q.editOnDt AS updatedAt,

        -- 👤 Query Creator
        u.Name AS userName,
        u.EmailId AS userEmail,
        u.isAdmin AS roleId,
        u.ProfilePicture AS profilePicture,

        r.RoleName AS roleName,

        -- 📘 Module Info
        m.ModuleName AS moduleName,
        sm.SubModuleName AS subModuleName,
        un.UnitName AS unitName,

        -- 📁 File Info
        f.FilesName AS fileName,
        f.FilePath AS filePath,
        f.FileType AS fileType,

        -- 👨‍🏫 Module Creator (optional)
        mc.Name AS moduleCreatorName

      FROM userquerytable q

      -- ✅ Correct JOIN (Query Owner)
      LEFT JOIN community_user u ON q.UserID = u.UserID

      -- ✅ Module Creator (extra info)
      LEFT JOIN community_user mc ON q.ModuleCreatorID = mc.UserID

      LEFT JOIN rolemaster r ON u.isAdmin = r.RoleID AND r.delStatus = 0

      LEFT JOIN moduledetails m ON q.ModuleID = m.ModuleID AND m.delStatus = 0
      LEFT JOIN submodulesdetails sm ON q.SubModuleID = sm.SubModuleID AND sm.delStatus = 0
      LEFT JOIN unitsdetails un ON q.UnitID = un.UnitID AND un.delStatus = 0
      LEFT JOIN filesdetails f ON q.FileID = f.FileID AND f.delStatus = 0

      WHERE ${whereConditions}
      ORDER BY q.AddOnDt DESC
    `;

    const queries = await sequelize.query(query, {
      replacements,
      type: QueryTypes.SELECT,
    });

    return {
      status: 200,
      response: {
        success: true,
        data: queries,
        message: "Queries retrieved successfully",
      },
    };
  } catch (error) {
    console.error("❌ Failed to retrieve queries:", error);
    return {
      status: 500,
      response: {
        success: false,
        message: "Something went wrong while retrieving queries",
      },
    };
  }
};

export const createReply = async (data) => {
  // 1️⃣ Check if reply already exists
  const existingReply = await User_Query_Replies.findOne({
    where: {
      QueryID: data.QueryID,
      delStatus: 0,
    },
  });

  if (existingReply) {
    throw new Error("Reply already exists for this query");
  }

  // 2️⃣ Create Reply
  const reply = await User_Query_Replies.create({
    QueryID: data.QueryID,
    RepliedBy: data.RepliedBy,
    ReplyText: data.ReplyText,
    AuthAdd: data.RepliedBy,
    AddOnDt: new Date(),
    delStatus: 0,
  });

  // 3️⃣ Update Query Status
  await User_Query_Table.update(
    {
      Status: "Answered",
      AuthLstEdt: data.RepliedBy,
      editOnDt: new Date(),
    },
    {
      where: {
        QueryID: data.QueryID,
        delStatus: 0,
      },
    },
  );

  return reply;
};

export const getReplyByQueryId = async (queryId) => {
  const reply = await User_Query_Replies.findOne({
    where: { QueryID: queryId, delStatus: 0 },
  });
  if (!reply) return null;

  const user = await User.findOne({
    where: { UserID: reply.RepliedBy },
    attributes: ["Name"],
  });

  return {
    ...reply.toJSON(),
    InstructorName: user?.Name || null,
  };

  return reply;
};

export const getQueriesByUser = async (userId) => {
  // 1️⃣ Get all queries of user
  const queries = await User_Query_Table.findAll({
    where: {
      UserID: userId,
      delStatus: 0,
    },
    order: [["AddOnDt", "DESC"]],
  });

  if (!queries.length) return [];

  // 2️⃣ Extract all IDs
  const queryIds = queries.map((q) => q.QueryID);
  const moduleIds = [...new Set(queries.map((q) => q.ModuleID))];
  const subModuleIds = [...new Set(queries.map((q) => q.SubModuleID))];
  const unitIds = [...new Set(queries.map((q) => q.UnitID))];
  const fileIds = [...new Set(queries.map((q) => q.FileID))];

  // 3️⃣ Fetch related data
  const replies = await User_Query_Replies.findAll({
    where: {
      QueryID: queryIds,
      delStatus: 0,
    },
  });

  const modules = await LMSModulesDetails.findAll({
    where: { ModuleID: moduleIds, delStatus: 0 },
  });

  const subModules = await LMSSubModulesDetails.findAll({
    where: { SubModuleID: subModuleIds, delStatus: 0 },
  });

  const units = await LMSUnitsDetails.findAll({
    where: { UnitID: unitIds, delStatus: 0 },
  });

  const files = await LMSFilesDetails.findAll({
    where: { FileID: fileIds, delStatus: 0 },
  });

  // 4️⃣ Convert to Map for fast lookup
  const moduleMap = new Map(modules.map((m) => [m.ModuleID, m]));
  const subModuleMap = new Map(subModules.map((s) => [s.SubModuleID, s]));
  const unitMap = new Map(units.map((u) => [u.UnitID, u]));
  const fileMap = new Map(files.map((f) => [f.FileID, f]));
  const replyMap = new Map(replies.map((r) => [r.QueryID, r]));

  // 5️⃣ Merge everything
  const finalData = queries.map((query) => {
    const module = moduleMap.get(query.ModuleID);
    const subModule = subModuleMap.get(query.SubModuleID);
    const unit = unitMap.get(query.UnitID);
    const file = fileMap.get(query.FileID);
    const reply = replyMap.get(query.QueryID);

    return {
      ...query.toJSON(),

      Module: module
        ? { ModuleID: module.ModuleID, ModuleName: module.ModuleName }
        : null,

      SubModule: subModule
        ? {
            SubModuleID: subModule.SubModuleID,
            SubModuleName: subModule.SubModuleName,
          }
        : null,

      Unit: unit ? { UnitID: unit.UnitID, UnitName: unit.UnitName } : null,

      File: file ? { FileID: file.FileID, FilesName: file.FilesName } : null,

      Reply: reply ? reply.toJSON() : null,
    };
  });

  return finalData;
};

export const updateUserQueryService = async (queryId, userId, updatedText) => {
  const query = await User_Query_Table.findOne({
    where: {
      QueryID: queryId,
      delStatus: 0,
    },
  });

  if (!query) {
    throw new Error("Query not found");
  }

  if (query.UserID !== userId) {
    throw new Error("Unauthorized");
  }

  if (query.Status !== "Pending") {
    throw new Error("Answered queries cannot be edited");
  }

  await query.update({
    QueryText: updatedText,
    editOnDt: new Date(),
    AuthLstEdt: userId.toString(),
  });

  return query;
};

export const deleteUserQueryService = async (queryId, userId) => {
  const query = await User_Query_Table.findOne({
    where: {
      QueryID: queryId,
      delStatus: 0,
    },
  });

  if (!query) {
    throw new Error("Query not found");
  }

  if (query.UserID !== userId) {
    throw new Error("Unauthorized");
  }

  if (query.Status !== "Pending") {
    throw new Error("Answered queries cannot be deleted");
  }

  await query.update({
    delStatus: 1,
    delOnDt: new Date(),
    AuthDel: userId.toString(),
  });

  return true;
};

export const getApprovalRequestsService = async (uniqueId) => {
  // Logged in user
  const currentUser = await User.findOne({
    where: {
      UserID: uniqueId,
      delStatus: 0,
    },
    attributes: ["UserID"],
  });

  if (!currentUser) {
    throw new Error("User not found.");
  }

  const approvalRequests = await db.sequelize.query(
    `
   SELECT
    md.ModuleID,
    md.ModuleName,
    md.ModuleDescription,
    md.ModuleImagePath,
    md.SortingOrder,

    la.LMSApprovalID,
    la.Status AS ApprovalStatus,
    la.Remark AS ApprovalRemark,
    la.ApprovalDate,
    la.ApprovalUserID,
    la.editOnDt AS ApprovalUpdatedOn,

    reviewer.Name AS ApprovalUserName,

    creator.UserID AS CreatorUserID,
    creator.Name AS CreatorName

FROM moduledetails md

INNER JOIN LMSApproval la
ON la.LMSApprovalID =
(
    SELECT MAX(x.LMSApprovalID)
    FROM LMSApproval x
    WHERE x.LMSID = md.ModuleID
      AND x.delStatus = 0
)

LEFT JOIN Community_User reviewer
ON reviewer.UserID = la.ApprovalUserID

LEFT JOIN Community_User creator
ON creator.UserID = md.AuthAdd

WHERE
    md.delStatus = 0
    AND la.Status = 'Pending'
    AND la.ApprovalUserID = :userId

ORDER BY
    la.editOnDt DESC,
    md.ModuleID DESC;
    `,

    {
      replacements: {
        userId: currentUser.UserID,
      },
      type: QueryTypes.SELECT,
    },
  );

  console.log("Approval Requests:", approvalRequests);
  console.log("Length:", approvalRequests.length);
  return approvalRequests;
};

export const approveModuleService = async (data, userEmail) => {
  return await db.sequelize.transaction(async (t) => {
    const { LMSID, Remark } = data;

    const reviewer = await User.findOne({
      where: {
        EmailId: userEmail,
        delStatus: 0,
      },
      transaction: t,
    });

    if (!reviewer) throw new Error("Reviewer not found.");

    await LMSApprovalTbl.create(
      {
        LMSID,

        ApprovalUserID: reviewer.UserID,

        Status: "Approved",

        ApprovalDate: new Date(),

        Remark: Remark?.trim() || "Approved successfully.",

        AuthAdd: reviewer.UserID,

        AddOnDt: new Date(),

        delStatus: 0,
      },
      {
        transaction: t,
      },
    );

    return {
      ApprovalStatus: "Approved",
      ApprovalRemark: Remark || "Approved successfully.",
      ApprovalDate: new Date(),
      ApprovalUserName: reviewer.Name,
    };
  });
};

export const rejectModuleService = async (data, userEmail) => {
  return await db.sequelize.transaction(async (t) => {
    const { LMSID, Remark } = data;

    const reviewer = await User.findOne({
      where: {
        EmailId: userEmail,
        delStatus: 0,
      },
      transaction: t,
    });

    if (!reviewer) throw new Error("Reviewer not found.");

    const approval = await LMSApprovalTbl.findOne({
      where: {
        LMSID,
        delStatus: 0,
      },
      transaction: t,
    });

    if (!approval) throw new Error("Approval record not found.");

    await LMSApprovalTbl.create(
      {
        LMSID,

        ApprovalUserID: reviewer.UserID,

        Status: "Rejected",

        ApprovalDate: new Date(),

        Remark: Remark?.trim() || "Rejected.",

        AuthAdd: reviewer.UserID,

        AddOnDt: new Date(),

        delStatus: 0,
      },
      {
        transaction: t,
      },
    );

    return {
      ApprovalStatus: "Rejected",

      ApprovalRemark: Remark || "Rejected.",

      ApprovalDate: new Date(),

      ApprovalUserName: reviewer.Name,
    };
  });
};

export const sendForApprovalService = async (data, userEmail) => {
  return await db.sequelize.transaction(async (t) => {
    const { LMSID, ApprovalUserID } = data;

    // Logged in user

    const currentUser = await User.findOne({
      where: {
        EmailId: userEmail,
        delStatus: 0,
      },
      transaction: t,
    });

    if (!currentUser) {
      throw new Error("User not found.");
    }

    // Reviewer

    const reviewer = await User.findOne({
      where: {
        UserID: ApprovalUserID,
        delStatus: 0,
      },
      transaction: t,
    });

    if (!reviewer) {
      throw new Error("Reviewer not found.");
    }

    await LMSApprovalTbl.create(
      {
        LMSID,

        ApprovalUserID: reviewer.UserID,

        Status: "Pending",

        Remark: "Waiting for review.",

        AuthAdd: currentUser.UserID,

        AddOnDt: new Date(),

        delStatus: 0,
      },
      {
        transaction: t,
      },
    );

    return {
      ApprovalStatus: "Pending",

      ApprovalRemark: "Waiting for review.",

      ApprovalUserID: reviewer.UserID,

      ApprovalUserName: reviewer.Name,

      ApprovalUpdatedOn: new Date(),
    };
  });
};

export const syncAllFilesToChatbot = async (uploadedBy = "SYSTEM") => {
  try {
    // Read environment variable after loading .env
    const chatbotUploadUrl = process.env.CHATBOT_UPLOAD_URL?.trim();

    if (!chatbotUploadUrl) {
      throw new Error("CHATBOT_UPLOAD_URL is missing in server/.env");
    }

    console.log("Chatbot upload URL configured:", Boolean(chatbotUploadUrl));

    // Fetch all active LMS files
    const result = await getAllActiveFilesService();

    if (!result.success) {
      throw new Error(result.message || "Unable to fetch LMS files");
    }

    const files = result.data || [];

    const supportedExtensions = [
      ".pdf",
      ".ppt",
      ".pptx",
      ".doc",
      ".docx",
      ".ipynb",
    ];

    const results = [];

    console.log("==================================");
    console.log("Starting LMS chatbot synchronization");
    console.log("Chatbot URL configured:", Boolean(chatbotUploadUrl));
    console.log("Total files:", files.length);
    console.log("==================================");

    for (const file of files) {
      let fileStream;

      try {
        // Validate file path
        if (!file.FilePath) {
          throw new Error("FilePath is missing in database");
        }

        // Skip external links
        if (
          file.FileType?.toLowerCase() === "link" ||
          /^https?:\/\//i.test(file.FilePath)
        ) {
          results.push({
            FileID: file.FileID,
            FileName: file.FilesName,
            status: "skipped",
            reason: "External link",
          });

          continue;
        }

        // Get extension from actual physical file path
        const extension = path.extname(file.FilePath).toLowerCase();

        if (!supportedExtensions.includes(extension)) {
          results.push({
            FileID: file.FileID,
            FileName: file.FilesName,
            status: "skipped",
            reason: `Unsupported extension: ${extension || "none"}`,
          });

          continue;
        }

        // Resolve physical file path
        // Example: /uploads/example.pdf
        // Result: server/uploads/example.pdf

        const relativeFilePath = file.FilePath.replace(/^[/\\]+/, "");

        const absoluteFilePath = path.resolve(
          currentDirectory,
          "..",
          relativeFilePath,
        );

        // Security check: prevent directory traversal
        const serverDirectory = path.resolve(currentDirectory, "..");

        const relativeCheck = path.relative(serverDirectory, absoluteFilePath);

        if (relativeCheck.startsWith("..") || path.isAbsolute(relativeCheck)) {
          throw new Error("Invalid file path");
        }

        // Check file existence
        if (!fs.existsSync(absoluteFilePath)) {
          throw new Error(`Physical file not found: ${absoluteFilePath}`);
        }

        const stats = fs.statSync(absoluteFilePath);

        if (!stats.isFile()) {
          throw new Error("Path does not point to a file");
        }

        console.log("----------------------------------");
        console.log("Syncing FileID:", file.FileID);
        console.log("File path:", absoluteFilePath);

        // Prepare upload filename
        const originalName = file.FilesName || `file_${file.FileID}`;

        const uploadFileName = originalName.toLowerCase().endsWith(extension)
          ? originalName
          : `${originalName}${extension}`;

        // Prepare multipart form data
        const formData = new FormData();

        fileStream = fs.createReadStream(absoluteFilePath);

        formData.append("file", fileStream, {
          filename: uploadFileName,
          contentType: file.FileType || "application/octet-stream",
          knownLength: stats.size,
        });

        // Chatbot API metadata
        formData.append("pdf_id", String(file.FileID));
        formData.append("uploaded_by", String(uploadedBy));
        formData.append("organization_id", "DGX_LMS");
        formData.append("platform", "AI_LMS");

        // Upload file
        const chatbotResponse = await axios.post(chatbotUploadUrl, formData, {
          headers: formData.getHeaders(),
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
          // timeout: 180000,
        });

        results.push({
          FileID: file.FileID,
          FileName: uploadFileName,
          status: "success",
          response: chatbotResponse.data,
        });

        console.log(`Successfully synced FileID: ${file.FileID}`);
      } catch (error) {
        console.error(
          `Failed to sync FileID ${file.FileID}:`,
          error.response?.data || error.message,
        );

        results.push({
          FileID: file.FileID,
          FileName: file.FilesName,
          status: "failed",
          reason:
            error.response?.data?.detail ||
            error.response?.data?.message ||
            error.message,
          httpStatus: error.response?.status || null,
        });
      } finally {
        if (fileStream && !fileStream.destroyed) {
          fileStream.destroy();
        }
      }
    }

    // Calculate summary
    const successful = results.filter(
      (item) => item.status === "success",
    ).length;

    const failed = results.filter((item) => item.status === "failed").length;

    const skipped = results.filter((item) => item.status === "skipped").length;

    console.log("==================================");
    console.log("Chatbot synchronization completed");
    console.log("Successful:", successful);
    console.log("Failed:", failed);
    console.log("Skipped:", skipped);
    console.log("==================================");

    return {
      success: failed === 0,
      message: "LMS chatbot synchronization completed",
      totalFiles: files.length,
      successful,
      failed,
      skipped,
      results,
    };
  } catch (error) {
    console.error(
      "Chatbot synchronization error:",
      error.stack || error.message,
    );

    return {
      success: false,
      message: error.message,
    };
  }
};
