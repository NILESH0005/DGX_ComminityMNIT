import React, { useState, useEffect, useContext } from "react";
import {
  useParams,
  useNavigate,
  useLocation,
  useSearchParams,
} from "react-router-dom";
import ApiContext from "../../context/ApiContext";
import ByteArrayImage from "../../utils/ByteArrayImage";
import ProgressBar from "./ProgressBar";
import {
  FaAngleDown,
  FaAngleUp,
  FaArrowLeft,
  FaClock,
  FaEye,
  FaStar,
  FaPlayCircle,
  FaCheckCircle,
  FaUser,
  FaUsers,
  FaLock,
} from "react-icons/fa";
import images from "../../../public/images";
import { motion, AnimatePresence } from "framer-motion";
import HeroModel from "./ChatBot";
import ChatBotModal from "./ChatBotModal";
import Swal from "sweetalert2";
import FinalAssessmentSection from "./FinalAssessmentSection";
import Badges from "./Badges";

const containerVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { staggerChildren: 0.1 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
  hover: { scale: 1.03, boxShadow: "0 10px 20px rgba(0,0,0,0.12)" },
};

const imageVariants = {
  hover: { scale: 1.05 },
  initial: { scale: 1 },
};

const descriptionVariants = {
  collapsed: { height: 72, opacity: 0.8, transition: { duration: 0.3 } },
  expanded: { height: "auto", opacity: 1, transition: { duration: 0.5 } },
};

const SubModuleCardNative = () => {
  const { moduleId: encodedModuleId } = useParams();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const decodeId = (encoded) => {
    if (!encoded) return null;

    try {
      // ✅ if already number → return directly
      if (!/^[A-Za-z0-9+/=]+$/.test(encoded)) {
        return encoded;
      }

      return atob(encoded);
    } catch {
      return encoded; // fallback instead of null
    }
  };
  const location = useLocation();

  const moduleId =
    decodeId(encodedModuleId) ||
    location.state?.moduleId ||
    localStorage.getItem("moduleId");
  const quizAccessOnSubModuleCompletion =
    location.state?.quizAccessOnSubModuleCompletion ??
    localStorage.getItem("quizAccessOnSubModuleCompletion");

  const hasCertificate =
    location.state?.hasCertificate ?? localStorage.getItem("hasCertificate");
  const eventType =
    location.state?.EventType ?? localStorage.getItem("EventType");
  const [searchParams] = useSearchParams();
  const [subModules, setSubModules] = useState([]);
  const [moduleName, setModuleName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { fetchData, userToken, user } = useContext(ApiContext);
  const [progressData, setProgressData] = useState(null);
  const totalClasses = progressData?.length || 0;

  const completedClasses =
    progressData?.filter((item) => item.readCount > 0).length || 0;

  const completionPercentage =
    totalClasses > 0 ? Math.round((completedClasses / totalClasses) * 100) : 0;

  const navigate = useNavigate();
  const [expandedDescriptions, setExpandedDescriptions] = useState({});
  const [viewedSubModules, setViewedSubModules] = useState(new Set());
  const [subModuleViews, setSubModuleViews] = useState([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [subModuleRatings, setSubModuleRatings] = useState({});
  const [hoverRatings, setHoverRatings] = useState({});
  const [ratingsLoaded, setRatingsLoaded] = useState(false);
  const [onBackShowSubModule, setOnBackShowSubModule] = useState(0);
  const totalHours = location.state?.totalHours;
  const totalMinutes = location.state?.totalMinutes;
  const [showBadges, setShowBadges] = useState(
    Boolean(location.state?.checkBadges),
  );

  // console.log("WHAT IS HOURS", totalHours);

  // Custom DGX Colors
  const DGX_COLORS = {
    green: {
      100: "#d1fae5",
      500: "#10b981",
      600: "#059669",
      700: "#047857",
    },
    blue: {
      100: "#dbeafe",
      500: "#3b82f6",
      600: "#2563eb",
      700: "#1d4ed8",
    },
  };

  useEffect(() => {
    const valueFromState = location.state?.onBackShowSubModule;
    const valueFromStorage = localStorage.getItem("onBackShowSubModule");

    const finalValue = valueFromState ?? Number(valueFromStorage) ?? 0;

    // console.log("🔥 FLAG VALUE:", finalValue);

    setOnBackShowSubModule(finalValue);
  }, []);

  const fetchSubModuleRatings = async (subModuleIds) => {
    try {
      const responses = await Promise.all(
        subModuleIds.map((id) =>
          fetchData(
            `lms/submodule-rating/${id}`,
            "GET",
            {},
            { "auth-token": userToken },
          ),
        ),
      );

      const ratings = {};
      responses.forEach((res, index) => {
        if (res?.success) {
          ratings[subModuleIds[index]] = res.data;
        }
      });

      setSubModuleRatings(ratings);
      setRatingsLoaded(true); // ✅ correct place
    } catch (err) {
      console.error("Failed to fetch ratings", err);
      setRatingsLoaded(true);
    }
  };

  const recordSubModuleView = async (subModuleId) => {
    try {
      if (!userToken) {
        console.log("User not logged in, skipping view recording");
        return;
      }

      const viewData = {
        ProcessName: "LMS",
        reference: subModuleId,
      };

      const response = await fetchData(
        "progressTrack/recordView",
        "POST",
        viewData,
        {
          "Content-Type": "application/json",
          "auth-token": userToken,
        },
      );

      if (response?.success) {
        if (response.data.alreadyViewed) {
          console.log("View was already recorded previously");
        } else {
          console.log("First-time view recorded successfully:", response.data);
        }
      } else {
        console.error("Error recording submodule view:", response?.message);
      }
    } catch (error) {
      console.error("Error recording submodule view:", error);
    }
  };

  const rateSubModule = async (subModuleId, ratingValue, subModuleName) => {
    try {
      if (!userToken) {
        Swal.fire({
          icon: "warning",
          title: "Login Required",
          text: "Please login to rate this submodule",
          confirmButtonColor: "#3b82f6",
        });
        return;
      }

      if (Number.isFinite(subModuleRatings[subModuleId]?.myRating)) {
        Swal.fire({
          icon: "info",
          title: "Already Rated",
          text: "You have already rated this submodule. Rating can only be done once.",
          confirmButtonColor: "#6b7280",
          showConfirmButton: true,
          timer: 3000,
        });
        return;
      }

      const result = await Swal.fire({
        title: "Rate Submodule",
        html: `
          <div class="text-center">
            <p class="mb-3">You are about to rate:</p>
            <p class="font-bold text-lg text-blue-600 mb-4">${subModuleName}</p>
            <div class="flex justify-center gap-2 mb-4">
              ${[1, 2, 3, 4, 5]
                .map(
                  (star) => `
                <span class="text-3xl ${
                  star <= ratingValue ? "text-yellow-400" : "text-gray-300"
                }">★</span>
              `,
                )
                .join("")}
            </div>
            <p class="text-gray-600 text-sm">Rating: <span class="font-bold">${ratingValue} out of 5</span></p>
            <p class="text-gray-500 text-xs mt-2">Note: Rating can only be done once per submodule</p>
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: "Submit Rating",
        cancelButtonText: "Cancel",
        confirmButtonColor: "#10b981",
        cancelButtonColor: "#6b7280",
        reverseButtons: true,
        customClass: {
          confirmButton: "px-6 py-2 rounded-lg",
          cancelButton: "px-6 py-2 rounded-lg",
        },
      });

      if (!result.isConfirmed) {
        return;
      }

      setRatingLoading(true);

      const payload = {
        reference: subModuleId,
        rating: ratingValue,
      };

      const response = await fetchData("lms/rate-submodule", "POST", payload, {
        "Content-Type": "application/json",
        "auth-token": userToken,
      });

      if (response?.success) {
        const updatedRatingResponse = await fetchData(
          `lms/submodule-rating/${subModuleId}`,
          "GET",
          {},
          {
            "auth-token": userToken,
          },
        );

        if (updatedRatingResponse?.success) {
          setSubModuleRatings((prev) => ({
            ...prev,
            [subModuleId]: {
              ...prev[subModuleId],
              myRating: ratingValue,
              avgRating: updatedRatingResponse.data.avgRating,
              totalRatings: updatedRatingResponse.data.totalRatings,
            },
          }));

          const newAvgRating = updatedRatingResponse.data?.avgRating || 0;

          Swal.fire({
            icon: "success",
            title: "Rating Submitted!",
            html: `
              <div class="text-center">
                <div class="flex justify-center gap-1 mb-3">
                  ${[1, 2, 3, 4, 5]
                    .map(
                      (star) => `
                    <span class="text-2xl ${
                      star <= ratingValue ? "text-yellow-400" : "text-gray-200"
                    }">★</span>
                  `,
                    )
                    .join("")}
                </div>
                <p class="text-gray-700">Your rating: <span class="font-bold text-green-600">${ratingValue}/5</span></p>
                <p class="text-gray-700">Average rating: <span class="font-bold text-blue-600">${newAvgRating.toFixed(
                  1,
                )}/5</span></p>
                <div class="mt-4 p-3 bg-gray-50 rounded-lg">
                  <p class="text-sm text-gray-600">
                    <i class="fas fa-info-circle mr-1"></i>
                    Thank you for your feedback! This helps improve our content quality.
                  </p>
                </div>
              </div>
            `,
            confirmButtonColor: "#10b981",
            showConfirmButton: true,
            timer: 5000,
          });
        } else {
          const updatedRatings = {
            ...subModuleRatings,
            [subModuleId]: {
              ...(subModuleRatings[subModuleId] || {}),
              myRating: ratingValue,
              avgRating:
                response.data?.newAverageRating ||
                subModuleRatings[subModuleId]?.avgRating ||
                0,
              totalRatings:
                (subModuleRatings[subModuleId]?.totalRatings || 0) + 1,
            },
          };

          setSubModuleRatings(updatedRatings);

          const newAvgRating = updatedRatings[subModuleId]?.avgRating || 0;

          Swal.fire({
            icon: "success",
            title: "Rating Submitted!",
            html: `
              <div class="text-center">
                <div class="flex justify-center gap-1 mb-3">
                  ${[1, 2, 3, 4, 5]
                    .map(
                      (star) => `
                    <span class="text-2xl ${
                      star <= ratingValue ? "text-yellow-400" : "text-gray-200"
                    }">★</span>
                  `,
                    )
                    .join("")}
                </div>
                <p class="text-gray-700">Your rating: <span class="font-bold text-green-600">${ratingValue}/5</span></p>
                <p class="text-gray-700">Average rating: <span class="font-bold text-blue-600">${newAvgRating.toFixed(
                  1,
                )}/5</span></p>
              </div>
            `,
            confirmButtonColor: "#10b981",
            showConfirmButton: true,
            timer: 5000,
          });
        }
      } else {
        Swal.fire({
          icon: "error",
          title: "Failed to Rate",
          text:
            response?.message || "Failed to submit rating. Please try again.",
          confirmButtonColor: "#ef4444",
        });
      }
    } catch (error) {
      console.error("Rate submodule error:", error);
      Swal.fire({
        icon: "error",
        title: "Error",
        text: "Something went wrong while rating. Please try again.",
        confirmButtonColor: "#ef4444",
      });
    } finally {
      setRatingLoading(false);
    }
  };

  const handleSubModuleClick = async (subModule) => {
    await recordSubModuleView(subModule.SubModuleID);

    const encodedId = btoa(subModule.SubModuleID.toString());

    localStorage.setItem("submoduleId", subModule.SubModuleID);

    navigate(`/submodule/${encodedId}`, {
      state: {
        moduleId,
        moduleName,
        submoduleName: subModule.SubModuleName,
      },
    });
  };

  const fetchAllData = async () => {
    try {
      setLoading(true);
      setError(null);

      const subModulesResponse = await fetchData(
        `dropdown/getSubModules?moduleId=${moduleId}`,
        "GET",
      );

      if (!subModulesResponse?.success) {
        setError(subModulesResponse?.message || "Failed to fetch submodules");
        return;
      }

      setSubModules(subModulesResponse.data);

      const subModuleIds = subModulesResponse.data.map((s) => s.SubModuleID);

      await fetchSubModuleRatings(subModuleIds);

      const progressResponse = await fetchData(
        "progressTrack/getModuleSubmoduleProgress",
        "POST",
        { moduleID: moduleId },
        {
          "Content-Type": "application/json",
          "auth-token": userToken,
        },
      );

      if (progressResponse?.success) {
        setProgressData(progressResponse.data);
      }

      const viewsResponse = await fetchData(
        "lms/submodule-views",
        "POST",
        {},
        {
          "Content-Type": "application/json",
          "auth-token": userToken,
        },
      );

      // console.log("what is reponse og view ", viewsResponse);
      if (viewsResponse?.success) {
        setSubModuleViews(viewsResponse.data);
      }

      const initialExpandedState = {};
      subModulesResponse.data.forEach((subModule) => {
        initialExpandedState[subModule.SubModuleID] = false;
      });
      setExpandedDescriptions(initialExpandedState);

      if (!moduleName) {
        const currentModule = subModulesResponse.data[0]?.ModuleName;
        if (currentModule) {
          setModuleName(currentModule);
          if (!searchParams.get("moduleName")) {
            navigate(`?moduleName=${encodeURIComponent(currentModule)}`, {
              replace: true,
            });
          }
        }
      }
    } catch (error) {
      setError("An error occurred while fetching data");
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (totalSeconds, estimatedTime) => {
    if (!totalSeconds || totalSeconds === 0) return "Not started";

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    } else {
      return `${seconds}s`;
    }
  };

  // const getProgressPercentage = (totalSeconds) => {
  //   const typicalSubModuleTime = 900;
  //   const percentage = Math.min(
  //     (totalSeconds / typicalSubModuleTime) * 100,
  //     100,
  //   );
  //   return Math.round(percentage);
  // };

  const getProgressPercentage = (totalSeconds, estimatedTime) => {
    // estimatedTime comes in MINUTES, totalSeconds in SECONDS
    const estimatedSeconds = Number(estimatedTime || 0) * 60;

    if (estimatedSeconds <= 0) return 0;

    const percentage = (Number(totalSeconds || 0) / estimatedSeconds) * 100;

    return Math.min(Math.round(percentage), 100);
  };

  const isSubModuleCompleted = (subModuleId) => {
    const view = subModuleViews.find(
      (v) => String(v.subModuleID) === String(subModuleId),
    );

    return !!view && Number(view.userViews) > 0;
  };

  const allSubModulesCompleted =
    subModules.length > 0 &&
    subModules.every((sm) => isSubModuleCompleted(sm.SubModuleID));
  const renderSubModuleImage = (subModule) => {
    const baseUploadsUrl = import.meta.env.VITE_API_UPLOADSURL;

    if (subModule.SubModuleImagePath) {
      const cleanPath = subModule.SubModuleImagePath.replace(/^\/+/, "");
      return (
        <motion.img
          src={`${baseUploadsUrl}/${cleanPath}`}
          alt={subModule.SubModuleName}
          className="w-full h-full object-cover"
          variants={imageVariants}
          initial="initial"
          whileHover="hover"
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = images.Noimage;
          }}
          loading="lazy"
        />
      );
    }

    if (subModule.SubModuleImageUrl) {
      return (
        <motion.img
          src={subModule.SubModuleImageUrl}
          alt={subModule.SubModuleName}
          className="w-full h-full object-cover"
          variants={imageVariants}
          initial="initial"
          whileHover="hover"
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = images.Noimage;
            e.target.className = "w-full h-full object-contain bg-gray-200 p-4";
          }}
          loading="lazy"
        />
      );
    }

    if (subModule.SubModuleImage) {
      return (
        <motion.div
          className="w-full h-full overflow-hidden"
          variants={imageVariants}
          initial="initial"
          whileHover="hover"
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
        >
          <ByteArrayImage
            byteArray={subModule.SubModuleImage.data}
            className="w-full h-full object-cover"
          />
        </motion.div>
      );
    }

    return (
      <div className="flex items-center justify-center h-full bg-gradient-to-br from-blue-100 to-green-100">
        <img
          src={images.Noimage}
          alt="No Image Available"
          className="w-2/3 h-2/3 object-contain opacity-70"
          loading="lazy"
        />
      </div>
    );
  };

  // Function to show rating info popup
  const showRatingInfo = (subModuleId, subModuleName, myRating) => {
    const ratingData = subModuleRatings[subModuleId] || {};
    const avgRating = ratingData.avgRating || 0;
    const totalRatings = ratingData.totalRatings || 0;

    let html = `
      <div class="text-left">
        <p class="font-bold text-lg text-blue-600 mb-2">${subModuleName}</p>
        
        <div class="mb-4">
          <p class="text-sm text-gray-600 mb-1">Average Rating</p>
          <div class="flex items-center gap-2">
            <div class="flex">
              ${[1, 2, 3, 4, 5]
                .map(
                  (star) => `
                <span class="text-xl ${
                  star <= avgRating ? "text-yellow-400" : "text-gray-300"
                }">★</span>
              `,
                )
                .join("")}
            </div>
            <span class="text-gray-700 font-bold">${avgRating.toFixed(
              1,
            )}/5</span>
            <span class="text-gray-500 text-sm">(${totalRatings} rating${
              totalRatings !== 1 ? "s" : ""
            })</span>
          </div>
        </div>
    `;

    if (Number.isFinite(myRating)) {
      html += `
        <div class="mb-4">
          <p class="text-sm text-gray-600 mb-1">Your Rating</p>
          <div class="flex items-center gap-2">
            <div class="flex">
              ${[1, 2, 3, 4, 5]
                .map(
                  (star) => `
                <span class="text-xl ${
                  star <= myRating ? "text-yellow-400" : "text-gray-300"
                }">★</span>
              `,
                )
                .join("")}
            </div>
            <span class="text-gray-700 font-bold">${myRating}/5</span>
            <span class="text-green-500">
              <i class="fas fa-check-circle"></i>
            </span>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="mb-4 p-3 bg-blue-50 rounded-lg">
          <p class="text-blue-800 text-sm">
            <i class="fas fa-info-circle mr-1"></i>
            You haven't rated this submodule yet. Click on the stars to rate!
          </p>
        </div>
      `;
    }

    html += `
        <div class="text-sm text-gray-500 mt-3 pt-3 border-t">
          <p><i class="fas fa-exclamation-circle mr-1"></i> Rating can only be done once per submodule</p>
          <p class="mt-1"><i class="fas fa-star mr-1"></i> Your feedback helps improve content quality</p>
        </div>
      </div>
    `;

    Swal.fire({
      title: "Rating Details",
      html: html,
      confirmButtonColor: "#3b82f6",
      confirmButtonText: "Got it",
      showCloseButton: true,
    });
  };

  const handleStarClickWhenRated = (subModuleId, subModuleName, myRating) => {
    Swal.fire({
      icon: "info",
      title: "Already Rated",
      html: `
        <div class="text-center">
          <p class="mb-3">You have already rated this submodule:</p>
          <p class="font-bold text-lg text-blue-600 mb-4">${subModuleName}</p>
          <div class="flex justify-center gap-2 mb-4">
            ${[1, 2, 3, 4, 5]
              .map(
                (star) => `
              <span class="text-3xl ${
                star <= myRating ? "text-yellow-400" : "text-gray-300"
              }">★</span>
            `,
              )
              .join("")}
          </div>
          <p class="text-gray-700">Your rating: <span class="font-bold text-green-600">${myRating}/5</span></p>
          <p class="text-gray-500 text-sm mt-2">Rating can only be done once per submodule</p>
        </div>
      `,
      confirmButtonColor: "#6b7280",
      confirmButtonText: "Got it",
    });
  };

  useEffect(() => {
    const nameFromParams = searchParams.get("moduleName");
    if (nameFromParams) {
      setModuleName(decodeURIComponent(nameFromParams));
    } else if (location.state?.moduleName) {
      setModuleName(location.state.moduleName);
    }

    fetchAllData();
  }, [moduleId, userToken]);

  const toggleDescription = (subModuleId, event) => {
    event.stopPropagation();
    setExpandedDescriptions((prev) => ({
      ...prev,
      [subModuleId]: !prev[subModuleId],
    }));
  };

  const isSubModuleLocked = (subModuleId) => {
    if (Number(onBackShowSubModule) !== 1) return false;

    const view = subModuleViews.find(
      (v) => String(v.subModuleID) === String(subModuleId),
    );

    // 🔥 ONLY THIS MATTERS NOW
    const isViewedByUser = view && Number(view.userViews) > 0;

    return !isViewedByUser;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-6 dark:bg-gray-900">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(6)].map((_, index) => (
              <div
                key={index}
                className="bg-white dark:bg-gray-800 rounded-xl shadow-md overflow-hidden h-[400px] flex flex-col"
              >
                <div className="h-48 bg-gray-200 dark:bg-gray-700 animate-pulse flex-shrink-0 rounded-t-xl"></div>
                <div className="p-6 flex-grow flex flex-col">
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/4 mb-4 animate-pulse"></div>
                  <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mb-3 animate-pulse"></div>
                  <div className="h-16 bg-gray-200 dark:bg-gray-700 rounded animate-pulse flex-grow"></div>
                  <div className="h-12 mt-4 flex items-center">
                    <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full"></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 p-6 dark:bg-gray-900">
        <div className="max-w-7xl mx-auto">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 text-center">
            <p className="text-red-500 mb-4">{error}</p>
            <button
              onClick={() => navigate(-1)}
              className="px-4 py-2 bg-gray-200 dark:bg-gray-700 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors duration-300"
            >
              Back to Modules
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-6 relative">
      <button
        onClick={() => navigate("/LearningPathNative")}
        aria-label="Back to all Modules"
        className="inline-flex items-center space-x-2 bg-white px-4 py-2 rounded-full shadow border border-gray-300
    hover:shadow-md hover:bg-gray-100 hover:border-gray-400
    focus:outline-none focus:ring-2 focus:ring-blue-400
    transition-all duration-150 group"
      >
        <FaArrowLeft
          className="text-gray-600 group-hover:-translate-x-1 group-hover:text-blue-700 transition-transform duration-150"
          aria-hidden="true"
        />
        <span className="font-semibold text-gray-700 group-hover:text-blue-700 transition-colors duration-150">
          All Modules
        </span>
        <span className="sr-only">Return to the module list page</span>
      </button>
      <div className="max-w-7xl mx-auto pt-6 px-2 sm:px-6 lg:px-8">
        {moduleName && (
          <motion.div
            className="w-full text-center mb-4 mt-4 px-2 sm:px-4"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          >
            <h1
              className=" text-2xl sm:text-3xl md:text-4xl lg:text-5xl
              font-extrabold leading-tight break-words text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-green-600 mb-2 select-none"
            >
              {moduleName}
            </h1>
            <p
              className="
              text-gray-600
              dark:text-gray-400
              text-sm
              sm:text-base
              md:text-lg
              font-light
              select-none
              px-2
            "
            >
              Explore the learning modules under this section
            </p>

            <div
              className="
    relative overflow-hidden
    rounded-2xl
    border border-white/20
    bg-white/70
    backdrop-blur-xl
    shadow-lg
    mt-5
  "
            >
              {/* Glow */}
              <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 via-green-500/5 to-purple-500/5" />

              <div
                className="
      relative z-10
      grid
      grid-cols-2
      lg:grid-cols-4
      divide-y
      lg:divide-y-0
      lg:divide-x
      divide-gray-200/60
    "
              >
                {[
                  {
                    title: "Milestones",
                    value: totalClasses,
                    color: "text-blue-600",
                  },
                  {
                    title: "Completed",
                    value: completedClasses,
                    color: "text-green-600",
                  },
                  {
                    title: "Progress",
                    value: `${completionPercentage}%`,
                    color: "text-purple-600",
                  },
                  {
                    title: "Duration",
                    value: `${totalHours} Hrs`,
                    color: "text-orange-500",
                  },
                ].map((item, index) => (
                  <div
                    key={index}
                    className="
          flex flex-col
          items-center
          justify-center
          px-3
          py-4
          sm:py-5
          text-center
          min-h-[90px]
        "
                  >
                    <div
                      className="
            text-[10px]
            sm:text-[11px]
            uppercase
            tracking-[0.2em]
            text-gray-500
            font-semibold
            mb-1
          "
                    >
                      {item.title}
                    </div>

                    <div
                      className={`
            text-xl
            sm:text-2xl
            md:text-3xl
            font-black
            ${item.color}
          `}
                    >
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Progress Bar */}
              <div className="h-1 bg-gray-100">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 via-green-500 to-purple-500 transition-all duration-700"
                  style={{
                    width: `${completionPercentage}%`,
                  }}
                />
              </div>
            </div>
            <div className="h-1 w-24 mx-auto mt-3 rounded-full bg-gradient-to-r from-blue-500 to-green-500"></div>
          </motion.div>
        )}

        <motion.div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {subModules.length > 0 ? (
            subModules.map((subModule) => {
              const isExpanded = expandedDescriptions[subModule.SubModuleID];
              const subModuleView = subModuleViews.find((v) => {
                const id = v.subModuleID || v.SubModuleID;
                return String(id) === String(subModule.SubModuleID);
              });
              const totalTimeSpent = subModuleView?.totalTimeSpent || 0;
              const isLocked = isSubModuleLocked(subModule.SubModuleID);
              const totalViews = subModuleView?.totalViews || 0;
              const ratingData = subModuleRatings[subModule.SubModuleID] || {};
              const avgRating = ratingData.avgRating || 0;
              const myRating = ratingData.myRating;
              const totalRatings = ratingData.totalRatings || 0;
              const progressItem = progressData?.find(
                (item) =>
                  String(item.SubModuleID) === String(subModule.SubModuleID),
              );

              // Progress = files completed / all files in the submodule, so
              // time spent on a single file can no longer fill the bar.
              const totalFileCount = Number(progressItem?.totalFileCount || 0);
              const completedFileCount = Number(
                progressItem?.completedFileCount || 0,
              );

              const progressPercentage =
                totalFileCount > 0
                  ? Math.min(
                      Math.round((completedFileCount / totalFileCount) * 100),
                      100,
                    )
                  : 0;
              const isRated =
                ratingsLoaded && myRating !== null && myRating !== undefined;

              return (
                <motion.div
                  key={subModule.SubModuleID}
                  layout
                  variants={cardVariants}
                  whileHover={!isLocked ? "hover" : undefined}
                  className={`bg-white dark:bg-gray-800 rounded-3xl shadow-lg flex flex-col overflow-hidden border border-white/40 transition-all duration-300 group backdrop-blur-lg bg-white/60 ${
                    isLocked
                      ? "opacity-50 cursor-not-allowed grayscale"
                      : "cursor-pointer hover:shadow-2xl"
                  }`}
                  onClick={() => {
                    if (isLocked) {
                      Swal.fire({
                        icon: "warning",
                        title: "Locked",
                        text: "This Sub Moudule is Locked",
                      });
                      return;
                    }

                    handleSubModuleClick(subModule);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      handleSubModuleClick(subModule);
                    }
                  }}
                >
                  {" "}
                  <div className="h-48 sm:h-44 md:h-40 bg-gray-100 dark:bg-gray-700 overflow-hidden relative">
                    {isLocked && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-10">
                        <FaLock className="text-white text-3xl" />
                      </div>
                    )}
                    {renderSubModuleImage(subModule)}
                    {(completedFileCount > 0 || totalTimeSpent > 0) && (
                      <div className="absolute bottom-0 left-0 right-0 px-3 pb-3">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-semibold text-white drop-shadow">
                            Progress
                          </span>

                          <span className="text-[11px] font-bold text-white bg-black/40 px-2 py-0.5 rounded-full backdrop-blur-sm">
                            {progressPercentage}%
                          </span>
                        </div>

                        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/20 backdrop-blur-md">
                          {/* Animated Fill */}
                          <div
                            className="
                            h-full
                            rounded-full
                            bg-gradient-to-r
                            from-blue-500
                            via-cyan-400
                            to-green-400
                            transition-all
                            duration-1000
                            ease-out
                            relative
                          "
                            style={{
                              width: `${progressPercentage}%`,
                            }}
                          >
                            {/* Glow Effect */}
                            <div className="absolute inset-0 bg-white/20 blur-sm" />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="p-6 flex flex-col flex-grow">
                    <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2 break-words hover:text-blue-600 dark:hover:text-green-400 transition-colors duration-200 select-text group-hover:text-blue-700">
                      {subModule.SubModuleName}
                    </h3>

                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-4 text-sm text-gray-600">
                        <div className="flex items-center gap-1.5">
                          <FaEye className="text-blue-400" />
                          <span className="font-medium">{totalViews}</span>
                          <span>views</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <FaClock className="text-green-400" />
                          <span className="font-medium">
                            {formatTime(totalTimeSpent)}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-2 cursor-pointer hover:text-blue-600 transition-colors"
                        onClick={(e) => {
                          e.stopPropagation();
                          showRatingInfo(
                            subModule.SubModuleID,
                            subModule.SubModuleName,
                            myRating,
                          );
                        }}
                        title="Click for rating details"
                      >
                        <FaUsers className="text-purple-400" />
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-gray-700">
                            {avgRating.toFixed(1)}
                          </span>
                          <div className="flex">
                            {[1, 2, 3, 4, 5].map((star) => {
                              const rating = avgRating;
                              if (star <= Math.floor(rating)) {
                                return (
                                  <FaStar
                                    key={star}
                                    className="text-xs text-yellow-400"
                                  />
                                );
                              } else if (
                                star === Math.ceil(rating) &&
                                rating % 1 > 0
                              ) {
                                return (
                                  <div key={star} className="relative">
                                    <FaStar className="text-xs text-gray-300 absolute" />
                                    <FaStar
                                      className="text-xs text-yellow-400"
                                      style={{
                                        clipPath: `inset(0 ${
                                          100 - (rating % 1) * 100
                                        }% 0 0)`,
                                      }}
                                    />
                                  </div>
                                );
                              } else {
                                return (
                                  <FaStar
                                    key={star}
                                    className="text-xs text-gray-300"
                                  />
                                );
                              }
                            })}
                          </div>
                          <span className="text-xs text-gray-500">
                            ({totalRatings})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mb-4 p-3 bg-gradient-to-r from-gray-50 to-blue-50 rounded-lg border border-gray-100">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((star) => {
                              const displayRating = isRated
                                ? myRating
                                : hoverRatings[subModule.SubModuleID] || 0;

                              const isFilled = star <= displayRating;

                              const isPartial =
                                star > displayRating &&
                                star - 1 < displayRating;

                              return (
                                <motion.button
                                  key={star}
                                  whileHover={
                                    !isRated && !ratingLoading
                                      ? { scale: 1.2 }
                                      : {}
                                  }
                                  whileTap={
                                    !isRated && !ratingLoading
                                      ? { scale: 0.9 }
                                      : {}
                                  }
                                  className={`transition-colors duration-200 ${
                                    isRated || ratingLoading
                                      ? "cursor-default"
                                      : "cursor-pointer"
                                  } ${
                                    isFilled
                                      ? "text-yellow-400"
                                      : isPartial
                                        ? "text-yellow-400 opacity-70"
                                        : "text-gray-300"
                                  }`}
                                  onMouseEnter={() => {
                                    if (!isRated && !ratingLoading) {
                                      setHoverRatings((prev) => ({
                                        ...prev,
                                        [subModule.SubModuleID]: star,
                                      }));
                                    }
                                  }}
                                  onMouseLeave={() => {
                                    if (!isRated && !ratingLoading) {
                                      setHoverRatings((prev) => ({
                                        ...prev,
                                        [subModule.SubModuleID]: 0,
                                      }));
                                    }
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();

                                    if (isRated) {
                                      handleStarClickWhenRated(
                                        subModule.SubModuleID,
                                        subModule.SubModuleName,
                                        myRating,
                                      );
                                      return;
                                    }

                                    if (!ratingLoading) {
                                      rateSubModule(
                                        subModule.SubModuleID,
                                        star,
                                        subModule.SubModuleName,
                                      );
                                    }
                                  }}
                                  disabled={isRated || ratingLoading}
                                >
                                  {isPartial ? (
                                    <div className="relative">
                                      <FaStar className="text-xl text-gray-300 absolute" />
                                      <FaStar
                                        className="text-xl text-yellow-400"
                                        style={{ clipPath: "inset(0 50% 0 0)" }}
                                      />
                                    </div>
                                  ) : (
                                    <FaStar className="text-xl" />
                                  )}
                                </motion.button>
                              );
                            })}
                          </div>

                          {isRated && (
                            <>
                              <span className="font-bold text-gray-700">
                                {myRating}/5
                              </span>
                              <FaCheckCircle className="text-green-500" />
                            </>
                          )}
                        </div>
                      </div>

                      {!isRated && (
                        <div className="mt-2 text-xs text-gray-500">
                          Rating can only be done once per submodule
                        </div>
                      )}
                    </div>

                    <div className="text-gray-700 dark:text-gray-300 text-base mb-4 select-text">
                      <p
                        className={`leading-relaxed ${
                          !isExpanded ? "line-clamp-3" : ""
                        }`}
                        aria-live="polite"
                      >
                        {subModule.SubModuleDescription ||
                          "No description available."}
                      </p>

                      {subModule.SubModuleDescription &&
                      subModule.SubModuleDescription.length > 100 ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDescription(subModule.SubModuleID, e);
                          }}
                          aria-label={
                            isExpanded
                              ? "Collapse description"
                              : "Expand description"
                          }
                          className="text-blue-500 hover:text-blue-700 mt-2 text-sm flex items-center group/button"
                        >
                          {isExpanded ? (
                            <>
                              <FaAngleUp className="mr-1 group-hover/button:-translate-y-0.5 transition-transform" />
                              Show Less
                            </>
                          ) : (
                            <>
                              <FaAngleDown className="mr-1 group-hover/button:translate-y-0.5 transition-transform" />
                              Read More
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </motion.div>
              );
            })
          ) : (
            <div className="col-span-full bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 text-center">
              <p className="text-gray-600 dark:text-gray-300">
                No submodules found for this module
              </p>
              <button
                onClick={() => navigate(-1)}
                className="mt-4 px-4 py-2 bg-gray-200 dark:bg-gray-700 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors duration-300"
              >
                Back to Modules
              </button>
            </div>
          )}
        </motion.div>
      </div>
      <button
        onClick={() => setIsChatOpen(true)}
        className="fixed bottom-6 right-6 z-50"
      >
        <div className="w-[120px] h-[120px] flex justify-center items-center">
          <HeroModel />
        </div>
      </button>
      <FinalAssessmentSection
        moduleId={moduleId}
        allSubModulesCompleted={allSubModulesCompleted}
        subModules={subModules}
        isSubModuleCompleted={isSubModuleCompleted}
        quizAccessOnSubModuleCompletion={quizAccessOnSubModuleCompletion}
        hasCertificate={hasCertificate}
        eventType={eventType}
      />{" "}
      {/* 👇 Chat Modal */}
      <ChatBotModal isOpen={isChatOpen} onClose={() => setIsChatOpen(false)} />
      {showBadges && user && (
        <Badges
          user={user}
          fetchData={fetchData}
          onClose={() => setShowBadges(false)}
        />
      )}
    </div>
  );
};

export default SubModuleCardNative;
