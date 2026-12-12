import { Link } from "react-router";

const ChooseSignup = () => {
  return (
    <div className="bg-white flex flex-col md:justify-center md:mt-20">

      {/* Zone principale */}
      <div className="flex flex-col md:flex-row">

        {/* Bloc Organisateur */}
        <section className="
          w-full md:w-1/2
          flex flex-col items-center
          px-6 py-12 md:px-20
          text-center
        ">
          <h2 className="text-2xl text-black md:text-3xl font-bold">
            Devenir organisateur ?
          </h2>

          <Link
            to="/auth/signup"
            state={{ intent: "organizer" }}
            className="
              mt-20 md:mt-16
              px-8 py-4 rounded-lg bg-black text-white
              text-lg font-medium
              hover:bg-gray-800 transition
            "
          >
            Inscription organisateur
          </Link>
        </section>

        {/* Séparateur */}
        <div className="h-px w-full bg-gray-300 md:h-auto md:w-px" />

        {/* Bloc Bénévole */}
        <section className="
          w-full md:w-1/2
          flex flex-col items-center
          px-6 py-12 md:px-20
          text-center
        ">
          <h2 className="text-2xl text-black md:text-3xl font-bold">
            Devenir bénévole ?
          </h2>

          <Link
            to="/auth/signup"
            state={{ intent: "volunteer" }}
            className="
              mt-20 md:mt-16
              px-8 py-4 rounded-lg bg-green-600 text-white
              text-lg font-medium
              hover:bg-green-700 transition
            "
          >
            Inscription bénévole
          </Link>
        </section>
      </div>

      {/* Footer */}
      <div className="py-4 text-center">
        <p className="text-sm text-gray-600 mb-2">
          Un seul compte suffit : vous pourrez être bénévole et organiser des événements.
        </p>
        <p className="text-sm text-gray-600">
          Vous avez déjà un compte ?{" "}
          <Link to="/login" className="font-medium hover:underline">
            Se connecter
          </Link>
        </p>
      </div>

    </div>
  );
};

export default ChooseSignup;
