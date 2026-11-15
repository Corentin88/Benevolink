interface IProgressBar {
    isCard:boolean
    TaskName ?: string
    numberOfVolunteer : number
    maxVolunteer : number
}

const ProgressBar = ({isCard, TaskName, numberOfVolunteer, maxVolunteer}:IProgressBar) => {
    return (
        isCard ? (
            <div className="progressBar flex flex-row items-center gap-2">
                <progress
                    className="progress progress-success w-div"
                    value={numberOfVolunteer}
                    max={maxVolunteer}
                />
                <div className="numberVolunter text text-xs">
                    {numberOfVolunteer}/{maxVolunteer}
                </div>
            </div>
        ) : (
            <div className="progressBar flex flex-col items-center gap-2">
                <div className=" text flex flex-row justify-between w-full">
                    <div className="TaskName text-xs">
                        {TaskName}
                    </div>
                    <div className="numberVolunter text-xs">
                        {numberOfVolunteer}/{maxVolunteer}
                    </div>
                </div>
                <progress
                    className="progress progress-success w-div"
                    value={numberOfVolunteer}
                    max={maxVolunteer}
                />
            </div>
        )
    )
}

export default ProgressBar;
