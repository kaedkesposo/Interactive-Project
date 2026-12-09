// loading in the data
Promise.all([
    d3.json("data/community_areas.geojson"),
    d3.csv("data/community_metrics.csv"),
    d3.csv("data/school_metrics.csv")
]).then(([areas, metrics, schools]) => { 
    const communityKey = name => name.trim().toUpperCase();
    const metricsByCommunity = new Map(
        metrics.map(row => [communityKey(row.community), row])
    ); 
    
// mapping chicago community areas
const projection = d3.geoMercator()
    .fitExtent([[15, 15], [585, 585]], areas);
    
    const drawPath = d3.geoPath(projection);
    const [[x0, y0], [x1, y1]] = drawPath.bounds(areas);

    // adding padding so that we can add the reference points
    const pad = { left: 10, right: 80, top: 10, bottom: 10 };
    d3.select("#map").attr("viewBox",
        `${x0 - pad.left} ${y0 - pad.top} ${x1 - x0 + pad.left + pad.right} ${y1 - y0 + pad.top + pad.bottom}`);
    const gray = "#e5e7eb";

    const paths = d3.select("#map")
        .selectAll("path")
        .data(areas.features)
        .join("path")
        .attr("d", drawPath)
        .attr("fill", gray)
        .attr("stroke", "#6b7280");

    
    const featureByName = new Map(
        areas.features.map(f => [communityKey(f.properties.community), f])
    );

    const labelSpots = [
        { key: "OHARE",         text: "O'Hare",        dx: -18 },
        { key: "ROGERS PARK",   text: "Rogers Park",   dx: 16,  dy: -4, side: "right" },
        { key: "LINCOLN PARK",  text: "Lincoln Park",  dx: 30,          side: "right" },
        { key: "LOOP",          text: "The Loop",      dx: 22,  dy: 6,  side: "right" },
        { key: "AUSTIN",        text: "Austin",        dx: -34,         side: "left" },
        { key: "CLEARING",      text: "Clearing",      dx: -34, dy: 20, side: "left"},
        { key: "HYDE PARK",     text: "Hyde Park",     dx: 22,  dy: 4,  side: "right" },
        { key: "SOUTH CHICAGO", text: "South Chicago", dx: 33,  dy: -2, side: "right" }
    ].map(spot => {
        const [cx, cy] = drawPath.centroid(featureByName.get(spot.key));
        return { ...spot, cx, cy, x: cx + (spot.dx ?? 0), y: cy + (spot.dy ?? 0) };
    });

    const sideInfo = {
        right: { anchor: "start", dir: 1 },
        left:  { anchor: "end",   dir: -1 }
    };

    const labelLayer = d3.select("#map").append("g").attr("class", "map-labels");

    labelLayer.selectAll("line")
        .data(labelSpots.filter(spot => spot.side))
        .join("line")
        .attr("class", "label-leader")
        .attr("x1", spot => spot.cx).attr("y1", spot => spot.cy)
        .attr("x2", spot => spot.x - sideInfo[spot.side].dir * 3)
        .attr("y2", spot => spot.y - 3);

    labelLayer.selectAll("text")
        .data(labelSpots)
        .join("text")
        .attr("class", "map-label")
        .attr("x", spot => spot.x).attr("y", spot => spot.y)
        .attr("text-anchor", spot => sideInfo[spot.side]?.anchor ?? "middle")
        .text(spot => spot.text);


    // creating a dictionary that contains the required variables for the 3 different metrics options
    const metricOptions = {
        growth: {
            column: "ela_growth",
            label: "ELA growth (effect size)",
            description: "ELA growth vs. typical growth statewide for students who started at a similar level. Teal areas grew more, orange areas less.",
            suffix: "",
            color: d3.scaleLinear()
                .domain([-0.5, 0, 0.5])
                .range(["#e9a23b", "#fafafa", "#2a9d8f"])
                .clamp(true),
            more: [
                "CPS's Academic Progress Indicator (API) is its student growth measure. It tracks the change in a student's achievement, using NCE (normal curve equivalent) scores, between the previous year and the current one.",
                "Effect size is the difference between that growth and typical growth across the state for students who started at a similar level. Zero means about typical, above zero means more growth than typical, and below zero means less.",
                "Because it compares students who started at similar levels, it measures progress, not where a school's scores stand. A school can have strong growth and low scores, or the reverse."
            ],
            link: { text: "CPS district data: metrics", url: "https://www.cps.edu/about/district-data/metrics/" },

        },
        essentials: {
            column: "avg_5essentials",
            label: "Average 5Essentials score",
            description: "School climate from teacher and student surveys: leaders, teachers, families, environment, instruction. Darker blue is stronger.",
            suffix: "",
            color: d3.scaleLinear()
                .domain([0, 100])
                .range(["#DEEBF7", "#084594"])
                .clamp(true),
            more: [
                "5Essentials is a yearly survey of teachers and students (students in grades 4 to 12), developed by researchers at the University of Chicago. It looks at five things: effective leaders, collaborative teachers, involved families, a supportive environment, and ambitious instruction.",
                "Higher scores mean teachers and students describe a stronger school climate. UChicago research found that schools strong in several of the five were much more likely to improve over time.",
                "Scores come from survey answers, and a school needs enough responses to get a report, so schools with too few responses have no score here."
            ],
            link: { text: "About the 5Essentials", url: "https://uchicagoimpact.org/our-offerings/5essentials" },

        },
        ca: {
            column: "chronic_absenteeism",
            label: "Chronic absenteeism",
            description: "The share of students who miss 10% or more of school days. Darker red means more students are regularly absent.",
            suffix: "%",
            color: d3.scaleLinear()
                .domain([0,100])
                .range(["#fef0d9", "#b30000"])
                .clamp(true),
            more: [
                "A student counts as chronically absent after missing 10% or more of the school year, which is about 18 days. Excused and unexcused absences both count.",
                "The map shows the average of each area's school rates.",
            ],
            link: { text: "CPS on chronic absenteeism", url: "https://www.cps.edu/schools/student-attendance/chronic-absenteeism/" },
        }
    };

    let selectedMetric = null;
    const idleDescription = "Pick a measure above. Map colors are area averages across schools; chart dots are individual schools.";
    
    let selectedAreas = [];
    const areaColors = ["#D55E00", "#CC79A7", "#009E73", "#E69F00", "#6A3D9A"];
    const areaColor = new Map();

    // code for the pop-up when clicking areas
    function getAreaRow(area) {
        return metricsByCommunity.get(communityKey(area.properties.community));
    }

    // specifying the specific metric (one that is currently bubbled in)
    function getMetricValue(row, metric) {
        const value = row?.[metric.column];
        if (value == null || value.trim() === "") return null;

        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    // the one-line description, plus the longer "More about this measure" popover
    function updateDescription(metric) {
        d3.select("#metric-description").text(metric?.description ?? idleDescription);

        d3.select("#metric-more")
            .property("hidden", !metric)
            .property("open", false);       // start closed whenever the measure changes

        const body = d3.select("#metric-more-body").html("");
        if (!metric) return;

        body.selectAll("p")
            .data(metric.more)
            .join("p")
            .text(paragraph => paragraph);

        body.append("p")
            .attr("class", "more-link")
            .append("a")
            .attr("href", metric.link.url)
            .attr("target", "_blank")
            .attr("rel", "noopener")
            .text(`${metric.link.text} (opens in a new tab)`);
    }

    // filtering to only include the areas that are in selectedAreas, max 5!
    function toggleArea(area) {
        if (selectedAreas.includes(area)) {
            selectedAreas = selectedAreas.filter(selected => selected !== area);
            areaColor.delete(area);
        } else if (selectedAreas.length < 5) {
            const used = new Set(areaColor.values());
            areaColor.set(area, areaColors.find(color => !used.has(color)));
            selectedAreas.push(area);
        }

        // after defining the community areas, update the map color and sscatters
        showAreaDetails();
        updateScatters();  
    }

    function showAreaDetails() {
        const metric = metricOptions[selectedMetric];
        const panel = d3.select("#area-details");
        
        // adds the bold outline for selected
        paths.classed("area-selected", area => selectedAreas.includes(area));
        
        // hides the pannel when there is no community area selected
        panel.property("hidden", selectedAreas.length === 0);

        const cards = panel.selectAll(".area-card")
            .data(selectedAreas, area => communityKey(area.properties.community))
            .join(enter => {
                const card = enter.append("article").attr("class", "area-card");
                // adding the x so we can get rid of a selected community area
                card.append("button")
                    .attr("type", "button")
                    .attr("class", "area-close")
                    .text("×");
                card.append("h2");
                card.append("p").attr("class", "school-count");
                card.append("p").attr("class", "metric-value");
                return card;
            });

        // get rid of the selected area
        cards.select(".area-close")
            .attr("aria-label", area => `Remove ${area.properties.community}`)
            .on("click", (event, area) => toggleArea(area));

        // adding the scatter plot colors to the community area boxes
        cards.select("h2").text(area => area.properties.community);
        cards.style("border-left", area => `6px solid ${areaColor.get(area)}`);

        cards.select(".school-count")
            .text(area => `Number of schools: ${getAreaRow(area)?.school_count || "Unavailable"}`);

        cards.select(".metric-value").text(area => {
            if (!metric) return "Select a metric to see its value.";

            const value = getMetricValue(getAreaRow(area), metric);
            const displayValue = value === null
                ? "Unavailable"
                : `${value.toFixed(2)}${metric.suffix}`;

            return `${metric.label}: ${displayValue}`;
        });
    }   

    // udpate the legend based on the selected metric
    function updateLegend(metric) {
        if (!metric) {
            d3.select("#legend-title").text("Pick a measure to see the color scale");
            d3.select("#legend-gradient").style("background", null);
            d3.select("#legend-labels").selectAll("span").remove();
            return;
        }

        d3.select("#legend-title").text(metric.label);

        const values = metric.color.domain();
        const colors = metric.color.range();

        d3.select("#legend-gradient")
            .style("background", `linear-gradient(to right, ${colors.join(", ")})`);

        d3.select("#legend-labels")
            .selectAll("span")
            .data(values)
            .join("span")
            .text(value => `${value}${metric.suffix}`);
    }
    
    // maps a community area to a color
    function schoolColor(row) {
        const area = selectedAreas.find(a =>
            communityKey(a.properties.community) === communityKey(row.community));
        return area ? areaColor.get(area) : null;
    }


    function drawScatter(svgSelector, xMetric, yMetric) {
        const svg = d3.select(svgSelector);
        svg.selectAll("*").remove();

        const margin = { top: 20, right: 20, bottom: 50, left: 55 };
        const width = 560, height = 220;

        // keep only schools that have both values
        const points = schools.filter(row =>
            getMetricValue(row, xMetric) !== null &&
            getMetricValue(row, yMetric) !== null
        );

        // takes the metric scale and turns it to pixel scale
        const x = d3.scaleLinear()
            .domain(d3.extent(points, row => getMetricValue(row, xMetric))).nice()
            .range([margin.left, width - margin.right]);
        const y = d3.scaleLinear()
            .domain(d3.extent(points, row => getMetricValue(row, yMetric))).nice()
            .range([height - margin.bottom, margin.top]);

        svg.append("g")
            .attr("transform", `translate(0, ${height - margin.bottom})`)
            .call(d3.axisBottom(x));
        svg.append("g")
            .attr("transform", `translate(${margin.left}, 0)`)
            .call(d3.axisLeft(y));
        
        // adds the axis titles
        svg.append("text")
            .attr("x", (margin.left + width - margin.right) / 2)
            .attr("y", height - 10)
            .attr("text-anchor", "middle")
            .text(xMetric.label);
        svg.append("text")
            .attr("transform", `translate(14, ${(margin.top + height - margin.bottom) / 2}) rotate(-90)`)
            .attr("text-anchor", "middle")
            .text(yMetric.label);

        // add the dots to the scatter plot, selecting the color and making the selected community area dots bigger
        svg.append("g")
            .selectAll("circle")
            .data(points)
            .join("circle")
            .attr("cx", row => x(getMetricValue(row, xMetric)))
            .attr("cy", row => y(getMetricValue(row, yMetric)))
            .attr("r", row => schoolColor(row) ? 4.5 : 3.5)
            .attr("fill", row => schoolColor(row) ?? "#6b7280")
            .attr("opacity", row => schoolColor(row) ? 0.9 : (selectedAreas.length ? 0.2 : 0.4))
            .sort((a, b) => d3.ascending(schoolColor(a) !== null, schoolColor(b) !== null))
            // add tooltip for the dots in the scatter plot
            .on("pointerenter", (event, row) => {
                const lines = [
                    row["School Name"],
                    row.community,
                    `${xMetric.label}: ${getMetricValue(row, xMetric).toFixed(2)}${xMetric.suffix}`,
                    `${yMetric.label}: ${getMetricValue(row, yMetric).toFixed(2)}${yMetric.suffix}`
                ];
                areaTooltip.text(lines.join("\n")).property("hidden", false);
                positionTooltip(event);
            })
            .on("pointermove", positionTooltip)
            .on("pointerleave", () => areaTooltip.property("hidden", true));
    }

    // create a place holder for the scatter plots so the page doesn't look empty before a metric is selected
    function drawPlaceholder(svgSelector) {
        const svg = d3.select(svgSelector);
        svg.selectAll("*").remove();

        svg.append("rect")
            .attr("x", 55).attr("y", 20)
            .attr("width", 485).attr("height", 150)
            .attr("fill", "#f9fafb")
            .attr("stroke", "#d1d5db")
            .attr("stroke-dasharray", "4 3");
        svg.append("text")
            .attr("x", 297.5).attr("y", 100)
            .attr("text-anchor", "middle")
            .attr("fill", "#6b7280")
            .text("Pick a measure to fill this chart");
    }

    function updateScatters() {
        if (!selectedMetric) {
            drawPlaceholder("#scatter-1");
            drawPlaceholder("#scatter-2");
            return;
        }

        // the selected metric is always x, the other two are the y
        const others = Object.keys(metricOptions).filter(id => id !== selectedMetric);
        drawScatter("#scatter-1", metricOptions[selectedMetric], metricOptions[others[0]]);
        drawScatter("#scatter-2", metricOptions[selectedMetric], metricOptions[others[1]]);
    }

    // coloring the map dependent on the metric selected
    d3.selectAll('input[name="metric"]').on("click", function () {
        selectedMetric = selectedMetric === this.value ? null : this.value;
        this.checked = selectedMetric !== null;

        const metric = metricOptions[selectedMetric];

        paths.attr("fill", area => {
            if (!metric) return gray;

            const value = getMetricValue(getAreaRow(area), metric);
            return value === null ? gray : metric.color(value);
        });
        
        updateLegend(metric);
        updateDescription(metric);
        showAreaDetails();
        updateScatters();
    });
    paths.on("click", (event, area) => toggleArea(area));

    // creates the tool tip box
    const areaTooltip = d3.select("#area-tooltip");

    function positionTooltip(event) {
        const box = areaTooltip.node().getBoundingClientRect();
        const left = Math.min(event.clientX + 12, window.innerWidth - box.width - 8);
        const top = Math.min(event.clientY + 12, window.innerHeight - box.height - 8);

        areaTooltip
            .style("left", `${Math.max(8, left)}px`)
            .style("top", `${Math.max(8, top)}px`);
    }
    
    paths
        .on("pointerenter", (event, area) => {
            if (event.pointerType === "touch") return;

            const row = getAreaRow(area);
            const metric = metricOptions[selectedMetric];
            const lines = [
                area.properties.community,
                `Number of schools: ${row?.school_count || "Unavailable"}`
            ];

            if (metric) {
                const value = getMetricValue(row, metric);
                const displayValue = value === null
                    ? "Unavailable"
                    : `${value.toFixed(2)}${metric.suffix}`;

                lines.push(`${metric.label}: ${displayValue}`);
            }

            areaTooltip.text(lines.join("\n")).property("hidden", false);
            positionTooltip(event);
        })
        .on("pointermove", event => {
            if (!areaTooltip.property("hidden")) positionTooltip(event);
        })
        .on("pointerleave", () => {
            areaTooltip.property("hidden", true);
        });
        // creates the empty starting state when the page loads in 
        updateLegend(null);
        updateScatters();
        updateDescription(null);
    });